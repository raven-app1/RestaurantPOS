import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit.ts";
import {
  HttpError,
  handleRouteError,
  jsonError,
  parseJsonBody,
  repriceOrderItems,
  requireApiAuth,
} from "@/lib/api.ts";
import {
  toObjectId,
  withTransaction,
  type OrderDoc,
  type PaymentDoc,
  type SettingsDoc,
} from "@/lib/db.ts";
import { deductBatchInventory } from "@/lib/inventory.ts";
import { computeOrderTotals } from "@/lib/money.ts";
import { addOrderItemsSchema } from "@/lib/schemas.ts";
import { bumpDomainRev } from "@/lib/sync.ts";

export const runtime = "nodejs";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req);
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const orderId = toObjectId(id);
    if (!orderId) return jsonError(400, "Invalid order id");

    const [order, payments] = await Promise.all([
      auth.db.collection<OrderDoc>("orders").findOne({ _id: orderId }),
      auth.db
        .collection<PaymentDoc>("payments")
        .find({ orderId })
        .sort({ createdAt: 1 })
        .toArray(),
    ]);
    if (!order) return jsonError(404, "Order not found");

    return NextResponse.json({
      order: {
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
      },
      payments: payments.map((p) => ({
        id: p._id.toHexString(),
        orderId: p.orderId.toHexString(),
        clientPaymentId: p.clientPaymentId,
        method: p.method,
        amountCents: p.amountCents,
        tenderedCents: p.tenderedCents,
        changeCents: p.changeCents,
        refundedCents: p.refundedCents,
        refundOfPaymentId: p.refundOfPaymentId?.toHexString(),
        ref: p.ref,
        type: p.type,
        createdBy: p.createdBy.toHexString(),
        createdAt: p.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * Adds a round-2+ kitchen batch of items to an active order.
 * Deducts inventory only for the newly added kitchenBatch when the order is already sent.
 */
export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "orders:create" });
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const orderId = toObjectId(id);
    if (!orderId) return jsonError(400, "Invalid order id");

    const parsed = await parseJsonBody(req, addOrderItemsSchema);
    if (parsed.error) return parsed.error;

    const now = new Date();
    const updatedOrder = await withTransaction(async (session, db) => {
      const ordersCol = db.collection<OrderDoc>("orders");
      const order = await ordersCol.findOne({ _id: orderId }, { session });
      if (!order) throw new HttpError(404, "Order not found");
      if (order.kitchenStatus === "cancelled" || order.kitchenStatus === "served") {
        throw new HttpError(
          409,
          `Cannot add items to an order with status "${order.kitchenStatus}"`
        );
      }

      const settings = await db
        .collection<SettingsDoc>("settings")
        .findOne({ _id: "default" }, { session });
      const allowNegativeStock = settings?.allowNegativeStock ?? false;

      const isHeld = order.kitchenStatus === "held";
      const nextBatch = (order.lastBatch ?? 1) + 1;

      const { items: addedItems, prepEtaMinutes: addedEta } = await repriceOrderItems({
        db,
        rawItems: parsed.data.items,
        kitchenBatch: nextBatch,
        sentAt: isHeld ? undefined : now,
        session,
      });

      let invTouched = false;
      const deductedBatches = [...(order.stockDeductedBatches ?? [])];
      if (!isHeld) {
        const count = await deductBatchInventory({
          db,
          session,
          orderId,
          kitchenBatch: nextBatch,
          items: addedItems,
          allowNegativeStock,
          actorId: auth.session.userId,
          now,
        });
        deductedBatches.push(nextBatch);
        invTouched = count > 0;
      }

      const allItems = [...order.items, ...addedItems];
      const discountCents = parsed.data.discountCents ?? order.discountCents;
      const totals = computeOrderTotals({
        items: allItems.map((item) => ({
          unitPriceCents: item.unitPriceCents,
          qty: item.qty,
          modifierDeltasCents: item.modifiers.map((m) => m.priceDeltaCents),
        })),
        discountCents,
        taxBps: order.taxBpsSnapshot,
        taxInclusive: order.taxInclusiveSnapshot ?? false,
        serviceChargeBps: order.serviceChargeBpsSnapshot ?? 0,
        discountBeforeTax: order.discountBeforeTaxSnapshot ?? true,
      });

      const nextPaymentStatus =
        order.paidCents >= totals.totalCents && totals.totalCents > 0
          ? "paid"
          : order.paidCents > 0
            ? "partially_paid"
            : "unpaid";

      const after = await ordersCol.findOneAndUpdate(
        { _id: orderId },
        {
          $set: {
            items: allItems,
            subtotalCents: totals.subtotalCents,
            discountCents: totals.discountCents,
            serviceChargeCents: totals.serviceChargeCents,
            taxCents: totals.taxCents,
            totalCents: totals.totalCents,
            paymentStatus: nextPaymentStatus,
            prepEtaMinutes: Math.max(order.prepEtaMinutes, addedEta),
            stockDeductedBatches: deductedBatches,
            lastBatch: nextBatch,
            updatedAt: now,
          },
        },
        { session, returnDocument: "after" }
      );
      if (!after) throw new HttpError(404, "Order not found");

      await bumpDomainRev(db, "orders", session);
      if (invTouched) await bumpDomainRev(db, "inventory", session);
      await recordAudit(
        db,
        {
          actorId: auth.session.userId,
          actorRole: auth.session.role,
          action: "order.items_added",
          entityType: "order",
          entityId: orderId.toHexString(),
          before: { totalCents: order.totalCents, lastBatch: order.lastBatch },
          after: {
            totalCents: after.totalCents,
            kitchenBatch: nextBatch,
            addedCount: addedItems.length,
          },
        },
        session
      );

      return after;
    });

    return NextResponse.json({
      order: {
        id: updatedOrder._id.toHexString(),
        orderNumber: updatedOrder.orderNumber,
        kitchenStatus: updatedOrder.kitchenStatus,
        paymentStatus: updatedOrder.paymentStatus,
        totalCents: updatedOrder.totalCents,
        paidCents: updatedOrder.paidCents,
        lastBatch: updatedOrder.lastBatch,
        stockDeductedBatches: updatedOrder.stockDeductedBatches,
        items: updatedOrder.items.map((item) => ({
          menuItemId: item.menuItemId.toHexString(),
          name: item.name,
          unitPriceCents: item.unitPriceCents,
          qty: item.qty,
          modifiers: item.modifiers,
          note: item.note,
          kitchenBatch: item.kitchenBatch,
          sentAt: item.sentAt?.toISOString(),
        })),
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
