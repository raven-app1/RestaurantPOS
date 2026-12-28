import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit.ts";
import { hasCapability } from "@/lib/auth.ts";
import {
  HttpError,
  handleRouteError,
  jsonError,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/api.ts";
import {
  toObjectId,
  withTransaction,
  type OrderDoc,
  type SettingsDoc,
} from "@/lib/db.ts";
import {
  deductBatchInventory,
  recordOrderInventoryReversal,
} from "@/lib/inventory.ts";
import { orderStatusSchema } from "@/lib/schemas.ts";
import { canTransitionKitchenStatus } from "@/lib/status.ts";
import { bumpDomainRev } from "@/lib/sync.ts";

export const runtime = "nodejs";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "kds:update" });
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const orderId = toObjectId(id);
    if (!orderId) return jsonError(400, "Invalid order id");

    const parsed = await parseJsonBody(req, orderStatusSchema);
    if (parsed.error) return parsed.error;
    const targetStatus = parsed.data.status;

    if (
      targetStatus === "cancelled" &&
      !hasCapability(auth.session.role, "orders:void")
    ) {
      return jsonError(403, "Cancelling orders requires orders:void permission");
    }

    const now = new Date();
    const updated = await withTransaction(async (session, db) => {
      const ordersCol = db.collection<OrderDoc>("orders");
      const order = await ordersCol.findOne({ _id: orderId }, { session });
      if (!order) throw new HttpError(404, "Order not found");

      if (order.kitchenStatus === targetStatus) {
        return order;
      }

      if (!canTransitionKitchenStatus(order.kitchenStatus, targetStatus)) {
        throw new HttpError(
          409,
          `Invalid status transition from "${order.kitchenStatus}" to "${targetStatus}"`
        );
      }

      const setFields: Record<string, unknown> = {
        kitchenStatus: targetStatus,
        updatedAt: now,
      };
      let invTouched = false;

      // Held -> new: fire order to KDS and deduct stock for every undeducted batch once.
      if (order.kitchenStatus === "held" && targetStatus === "new") {
        const settings = await db
          .collection<SettingsDoc>("settings")
          .findOne({ _id: "default" }, { session });
        const allowNegativeStock = settings?.allowNegativeStock ?? false;

        const deductedSet = new Set(order.stockDeductedBatches ?? []);
        const batches = [...new Set(order.items.map((item) => item.kitchenBatch))].sort(
          (a, b) => a - b
        );
        for (const batch of batches) {
          if (deductedSet.has(batch)) continue;
          const batchItems = order.items.filter((item) => item.kitchenBatch === batch);
          const count = await deductBatchInventory({
            db,
            session,
            orderId,
            kitchenBatch: batch,
            items: batchItems,
            allowNegativeStock,
            actorId: auth.session.userId,
            now,
          });
          deductedSet.add(batch);
          if (count > 0) invTouched = true;
        }
        setFields.stockDeductedBatches = [...deductedSet].sort((a, b) => a - b);
        setFields.items = order.items.map((item) =>
          item.sentAt ? item : { ...item, sentAt: now }
        );
      }

      // Cancellation inventory policy: auto-restock only from unstarted "new"; else waste unless authorized restock: true.
      if (targetStatus === "cancelled") {
        setFields.cancelReason = parsed.data.reason ?? "Cancelled";
        if (order.paidCents === 0) {
          setFields.paymentStatus = "voided";
        }
        if (order.kitchenStatus !== "held") {
          const autoRestock = order.kitchenStatus === "new";
          const shouldRestock = autoRestock || Boolean(parsed.data.restock);
          if (parsed.data.restock && !hasCapability(auth.session.role, "orders:void")) {
            throw new HttpError(403, "Restock override requires orders:void permission");
          }
          const written = await recordOrderInventoryReversal({
            db,
            session,
            order,
            restock: shouldRestock,
            keyPrefix: shouldRestock ? "cancel-restock" : "cancel-waste",
            actorId: auth.session.userId,
            now,
          });
          if (written > 0) invTouched = true;
        }
      }

      const after = await ordersCol.findOneAndUpdate(
        { _id: orderId, kitchenStatus: order.kitchenStatus },
        { $set: setFields },
        { session, returnDocument: "after" }
      );
      if (!after) {
        throw new HttpError(409, "Order status changed concurrently; please retry");
      }

      await bumpDomainRev(db, "orders", session);
      if (invTouched) await bumpDomainRev(db, "inventory", session);

      if (targetStatus === "cancelled" || parsed.data.restock || order.kitchenStatus === "held") {
        await recordAudit(
          db,
          {
            actorId: auth.session.userId,
            actorRole: auth.session.role,
            action: `order.status.${targetStatus}`,
            entityType: "order",
            entityId: orderId.toHexString(),
            reason: parsed.data.reason,
            before: { kitchenStatus: order.kitchenStatus },
            after: {
              kitchenStatus: targetStatus,
              restock:
                targetStatus === "cancelled"
                  ? order.kitchenStatus === "new" || Boolean(parsed.data.restock)
                  : undefined,
            },
          },
          session
        );
      }

      return after;
    });

    return NextResponse.json({
      order: {
        id: updated._id.toHexString(),
        orderNumber: updated.orderNumber,
        kitchenStatus: updated.kitchenStatus,
        paymentStatus: updated.paymentStatus,
        stockDeductedBatches: updated.stockDeductedBatches ?? [],
        updatedAt: updated.updatedAt.toISOString(),
        cancelReason: updated.cancelReason,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
