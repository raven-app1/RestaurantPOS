import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { recordAudit } from "@/lib/audit.ts";
import {
  HttpError,
  decodeCursor,
  encodeCursor,
  handleRouteError,
  jsonError,
  parseJsonBody,
  repriceOrderItems,
  requireApiAuth,
} from "@/lib/api.ts";
import {
  toObjectId,
  withTransaction,
  type CounterDoc,
  type OrderDoc,
  type SettingsDoc,
  type TableDoc,
} from "@/lib/db.ts";
import { deductBatchInventory } from "@/lib/inventory.ts";
import { computeOrderTotals } from "@/lib/money.ts";
import { createOrderSchema } from "@/lib/schemas.ts";
import { bumpDomainRev } from "@/lib/sync.ts";

export const runtime = "nodejs";

function serializeOrder(order: OrderDoc) {
  return {
    id: order._id.toHexString(),
    orderNumber: order.orderNumber,
    clientOrderId: order.clientOrderId,
    type: order.type,
    tableId: order.tableId?.toHexString(),
    tableCode: order.tableCode,
    guests: order.guests,
    customer: order.customer,
    kitchenStatus: order.kitchenStatus,
    paymentStatus: order.paymentStatus,
    items: order.items.map((item) => ({
      menuItemId: item.menuItemId.toHexString(),
      name: item.name,
      unitPriceCents: item.unitPriceCents,
      qty: item.qty,
      modifiers: item.modifiers,
      note: item.note,
      kitchenBatch: item.kitchenBatch,
      sentAt: item.sentAt?.toISOString(),
    })),
    subtotalCents: order.subtotalCents,
    discountCents: order.discountCents,
    serviceChargeCents: order.serviceChargeCents,
    taxCents: order.taxCents,
    totalCents: order.totalCents,
    paidCents: order.paidCents,
    taxBpsSnapshot: order.taxBpsSnapshot,
    prepEtaMinutes: order.prepEtaMinutes,
    stockDeductedBatches: order.stockDeductedBatches ?? [],
    lastBatch: order.lastBatch ?? 1,
    createdBy: order.createdBy.toHexString(),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    paidAt: order.paidAt?.toISOString(),
    refundedAt: order.refundedAt?.toISOString(),
    cancelReason: order.cancelReason,
  };
}

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req);
    if (auth.error) return auth.error;

    const url = new URL(req.url);
    const limitParam = Number(url.searchParams.get("limit") ?? "30");
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(Math.floor(limitParam), 1), 50)
      : 30;

    const filter: Record<string, unknown> = {};
    const statusParam = url.searchParams.get("kitchenStatus")?.trim();
    if (statusParam) {
      filter.kitchenStatus = { $in: statusParam.split(",").map((s) => s.trim()) };
    }
    const paymentParam = url.searchParams.get("paymentStatus")?.trim();
    if (paymentParam) {
      filter.paymentStatus = { $in: paymentParam.split(",").map((s) => s.trim()) };
    }
    const tableIdParam = url.searchParams.get("tableId")?.trim();
    if (tableIdParam) {
      const tid = toObjectId(tableIdParam);
      if (!tid) return jsonError(400, "Invalid tableId");
      filter.tableId = tid;
    }
    const q = url.searchParams.get("q")?.trim();
    if (q) {
      const num = Number(q.replace(/^#/, ""));
      if (Number.isInteger(num) && num > 0) {
        filter.orderNumber = num;
      } else {
        filter.tableCode = q.toUpperCase();
      }
    }

    const cursor = decodeCursor(url.searchParams.get("cursor"));
    if (cursor) {
      const oid = toObjectId(cursor.id);
      if (oid) {
        filter.$or = [
          { createdAt: { $lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, _id: { $lt: oid } },
        ];
      }
    }

    const sortDir = url.searchParams.get("sort") === "asc" ? 1 : -1;
    const rows = await auth.db
      .collection<OrderDoc>("orders")
      .find(filter)
      .sort({ createdAt: sortDir, _id: sortDir })
      .limit(limit + 1)
      .toArray();

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];

    return NextResponse.json({
      orders: page.map(serializeOrder),
      nextCursor:
        hasMore && last ? encodeCursor(last.createdAt, last._id.toHexString()) : null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "orders:create" });
    if (auth.error) return auth.error;

    const parsed = await parseJsonBody(req, createOrderSchema);
    if (parsed.error) return parsed.error;
    const input = parsed.data;

    if (input.type === "dine_in" && !input.tableId) {
      return jsonError(400, "Dine-in orders require a tableId");
    }

    // Fast idempotency check before opening a transaction.
    if (input.clientOrderId) {
      const existing = await auth.db
        .collection<OrderDoc>("orders")
        .findOne({ clientOrderId: input.clientOrderId });
      if (existing) {
        return NextResponse.json({
          order: serializeOrder(existing),
          deduplicated: true,
        });
      }
    }

    const now = new Date();
    let createdOrder: OrderDoc;
    let deduplicated = false;

    try {
      const result = await withTransaction(async (session, db) => {
        if (input.clientOrderId) {
          const dup = await db
            .collection<OrderDoc>("orders")
            .findOne({ clientOrderId: input.clientOrderId }, { session });
          if (dup) {
            return { order: dup, deduplicated: true };
          }
        }

        let tableDoc: TableDoc | null = null;
        if (input.tableId) {
          const tid = toObjectId(input.tableId);
          if (!tid) throw new HttpError(400, "Invalid tableId");
          tableDoc = await db
            .collection<TableDoc>("tables")
            .findOne({ _id: tid, active: true }, { session });
          if (!tableDoc) throw new HttpError(404, "Active table not found");
        }

        const settings = await db
          .collection<SettingsDoc>("settings")
          .findOne({ _id: "default" }, { session });
        const taxBps = settings?.taxBps ?? 1000;
        const taxInclusive = settings?.taxInclusive ?? false;
        const discountBeforeTax = settings?.discountBeforeTax ?? true;
        const serviceChargeBps = settings?.serviceChargeBps ?? 0;
        const allowNegativeStock = settings?.allowNegativeStock ?? false;

        const { items, prepEtaMinutes } = await repriceOrderItems({
          db,
          rawItems: input.items,
          kitchenBatch: 1,
          sentAt: input.hold ? undefined : now,
          session,
        });

        const totals = computeOrderTotals({
          items: items.map((item) => ({
            unitPriceCents: item.unitPriceCents,
            qty: item.qty,
            modifierDeltasCents: item.modifiers.map((m) => m.priceDeltaCents),
          })),
          discountCents: input.discountCents,
          taxBps,
          taxInclusive,
          serviceChargeBps,
          discountBeforeTax,
        });

        const orderId = new ObjectId();
        let stockDeductedBatches: number[] = [];
        let invTouched = false;

        // Deduct stock only on direct placement (new); held orders deduct zero stock until fired.
        if (!input.hold) {
          const count = await deductBatchInventory({
            db,
            session,
            orderId,
            kitchenBatch: 1,
            items,
            allowNegativeStock,
            actorId: auth.session.userId,
            now,
          });
          stockDeductedBatches = [1];
          invTouched = count > 0;
        }

        const counter = await db.collection<CounterDoc>("counters").findOneAndUpdate(
          { _id: "orderNumber" },
          { $inc: { seq: 1 } },
          { upsert: true, returnDocument: "after", session }
        );
        const orderNumber = counter?.seq ?? 101;

        const order: OrderDoc = {
          _id: orderId,
          orderNumber,
          ...(input.clientOrderId ? { clientOrderId: input.clientOrderId } : {}),
          type: input.type,
          ...(tableDoc ? { tableId: tableDoc._id, tableCode: tableDoc.code } : {}),
          ...(input.guests ? { guests: input.guests } : {}),
          ...(input.customer ? { customer: input.customer } : {}),
          kitchenStatus: input.hold ? "held" : "new",
          paymentStatus: "unpaid",
          items,
          subtotalCents: totals.subtotalCents,
          discountCents: totals.discountCents,
          serviceChargeCents: totals.serviceChargeCents,
          taxCents: totals.taxCents,
          totalCents: totals.totalCents,
          paidCents: 0,
          taxBpsSnapshot: taxBps,
          taxInclusiveSnapshot: taxInclusive,
          discountBeforeTaxSnapshot: discountBeforeTax,
          serviceChargeBpsSnapshot: serviceChargeBps,
          prepEtaMinutes,
          stockDeductedBatches,
          lastBatch: 1,
          createdBy: auth.session.userId,
          createdAt: now,
          updatedAt: now,
        };

        await db.collection<OrderDoc>("orders").insertOne(order, { session });
        await bumpDomainRev(db, "orders", session);
        if (invTouched) {
          await bumpDomainRev(db, "inventory", session);
        }
        await recordAudit(
          db,
          {
            actorId: auth.session.userId,
            actorRole: auth.session.role,
            action: input.hold ? "order.held" : "order.created",
            entityType: "order",
            entityId: orderId.toHexString(),
            after: {
              orderNumber,
              type: order.type,
              tableCode: order.tableCode,
              kitchenStatus: order.kitchenStatus,
              totalCents: order.totalCents,
            },
          },
          session
        );

        return { order, deduplicated: false };
      });
      createdOrder = result.order;
      deduplicated = result.deduplicated;
    } catch (err) {
      if (
        input.clientOrderId &&
        err &&
        typeof err === "object" &&
        (err as { code?: number }).code === 11000
      ) {
        const existing = await auth.db
          .collection<OrderDoc>("orders")
          .findOne({ clientOrderId: input.clientOrderId });
        if (existing) {
          return NextResponse.json({
            order: serializeOrder(existing),
            deduplicated: true,
          });
        }
      }
      throw err;
    }

    return NextResponse.json(
      { order: serializeOrder(createdOrder), deduplicated },
      { status: deduplicated ? 200 : 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
