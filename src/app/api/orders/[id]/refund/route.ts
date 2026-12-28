import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { recordAudit } from "@/lib/audit.ts";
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
  type PaymentDoc,
} from "@/lib/db.ts";
import { recordOrderInventoryReversal } from "@/lib/inventory.ts";
import { refundSchema } from "@/lib/schemas.ts";
import { bumpDomainRev } from "@/lib/sync.ts";

export const runtime = "nodejs";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "payments:refund" });
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const orderId = toObjectId(id);
    if (!orderId) return jsonError(400, "Invalid order id");

    const parsed = await parseJsonBody(req, refundSchema);
    if (parsed.error) return parsed.error;
    const input = parsed.data;

    const targetPaymentId = toObjectId(input.paymentId);
    if (!targetPaymentId) return jsonError(400, "Invalid paymentId");

    const now = new Date();
    const result = await withTransaction(async (session, db) => {
      const paymentsCol = db.collection<PaymentDoc>("payments");
      if (input.clientPaymentId) {
        const dup = await paymentsCol.findOne(
          { clientPaymentId: input.clientPaymentId },
          { session }
        );
        if (dup) {
          const ord = await db
            .collection<OrderDoc>("orders")
            .findOne({ _id: orderId }, { session });
          return { refund: dup, order: ord!, deduplicated: true };
        }
      }

      const ordersCol = db.collection<OrderDoc>("orders");
      const order = await ordersCol.findOne({ _id: orderId }, { session });
      if (!order) throw new HttpError(404, "Order not found");

      const original = await paymentsCol.findOne(
        { _id: targetPaymentId, orderId, type: "charge" },
        { session }
      );
      if (!original) {
        throw new HttpError(404, "Original charge payment not found for this order");
      }

      // Atomic refund cap prevents concurrent or duplicate refunds from exceeding original charge.
      const updatedOriginal = await paymentsCol.findOneAndUpdate(
        {
          _id: targetPaymentId,
          refundedCents: { $lte: original.amountCents - input.amountCents },
        },
        { $inc: { refundedCents: input.amountCents } },
        { session, returnDocument: "after" }
      );
      if (!updatedOriginal) {
        throw new HttpError(409, "Refund amount exceeds remaining refundable balance");
      }

      const refundId = new ObjectId();
      const refundDoc: PaymentDoc = {
        _id: refundId,
        orderId,
        ...(input.clientPaymentId ? { clientPaymentId: input.clientPaymentId } : {}),
        method: original.method,
        // Store refunds as unsigned positive amounts; reports aggregate charge - refund.
        amountCents: input.amountCents,
        tenderedCents: input.amountCents,
        changeCents: 0,
        refundedCents: 0,
        refundOfPaymentId: original._id,
        ref: input.reason,
        type: "refund",
        createdBy: auth.session.userId,
        createdAt: now,
      };
      await paymentsCol.insertOne(refundDoc, { session });

      const chargesAgg = await paymentsCol
        .aggregate<{ totalRefunded: number }>(
          [
            { $match: { orderId, type: "refund" } },
            { $group: { _id: null, totalRefunded: { $sum: "$amountCents" } } },
          ],
          { session }
        )
        .toArray();
      const totalRefunded = chargesAgg[0]?.totalRefunded ?? 0;
      const fullyRefunded = totalRefunded >= order.paidCents && order.paidCents > 0;

      const updatedOrder = await ordersCol.findOneAndUpdate(
        { _id: orderId },
        {
          $set: {
            updatedAt: now,
            ...(fullyRefunded
              ? { paymentStatus: "refunded", refundedAt: now }
              : {}),
          },
        },
        { session, returnDocument: "after" }
      );

      const written = await recordOrderInventoryReversal({
        db,
        session,
        order,
        restock: Boolean(input.restock),
        keyPrefix: input.restock
          ? "refund-restock"
          : `refund-waste:${refundId.toHexString()}`,
        actorId: auth.session.userId,
        now,
      });

      await bumpDomainRev(db, "orders", session);
      if (written > 0) await bumpDomainRev(db, "inventory", session);

      await recordAudit(
        db,
        {
          actorId: auth.session.userId,
          actorRole: auth.session.role,
          action: "payment.refunded",
          entityType: "order",
          entityId: orderId.toHexString(),
          reason: input.reason,
          before: { refundedCents: original.refundedCents },
          after: {
            refundId: refundId.toHexString(),
            paymentId: original._id.toHexString(),
            amountCents: input.amountCents,
            restock: Boolean(input.restock),
            paymentStatus: updatedOrder?.paymentStatus,
          },
        },
        session
      );

      return { refund: refundDoc, order: updatedOrder!, deduplicated: false };
    });

    return NextResponse.json(
      {
        deduplicated: result.deduplicated,
        refund: {
          id: result.refund._id.toHexString(),
          orderId: result.refund.orderId.toHexString(),
          method: result.refund.method,
          amountCents: result.refund.amountCents,
          type: result.refund.type,
          refundOfPaymentId: result.refund.refundOfPaymentId?.toHexString(),
        },
        order: {
          id: result.order._id.toHexString(),
          paymentStatus: result.order.paymentStatus,
          refundedAt: result.order.refundedAt?.toISOString(),
        },
      },
      { status: result.deduplicated ? 200 : 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
