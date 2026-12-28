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
import { computeCashPayment } from "@/lib/money.ts";
import { paymentSchema } from "@/lib/schemas.ts";
import { bumpDomainRev } from "@/lib/sync.ts";

export const runtime = "nodejs";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "payments:capture" });
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const orderId = toObjectId(id);
    if (!orderId) return jsonError(400, "Invalid order id");

    const parsed = await parseJsonBody(req, paymentSchema);
    if (parsed.error) return parsed.error;
    const input = parsed.data;

    // Fast idempotency check before transaction.
    if (input.clientPaymentId) {
      const existingPay = await auth.db
        .collection<PaymentDoc>("payments")
        .findOne({ clientPaymentId: input.clientPaymentId });
      if (existingPay) {
        const order = await auth.db
          .collection<OrderDoc>("orders")
          .findOne({ _id: existingPay.orderId });
        return NextResponse.json({
          deduplicated: true,
          payment: {
            id: existingPay._id.toHexString(),
            orderId: existingPay.orderId.toHexString(),
            method: existingPay.method,
            amountCents: existingPay.amountCents,
            tenderedCents: existingPay.tenderedCents,
            changeCents: existingPay.changeCents,
            type: existingPay.type,
          },
          order: order
            ? {
                id: order._id.toHexString(),
                orderNumber: order.orderNumber,
                paidCents: order.paidCents,
                totalCents: order.totalCents,
                paymentStatus: order.paymentStatus,
                paidAt: order.paidAt?.toISOString(),
              }
            : null,
        });
      }
    }

    const now = new Date();
    let result;
    try {
      result = await withTransaction(async (session, db) => {
        if (input.clientPaymentId) {
          const dup = await db
            .collection<PaymentDoc>("payments")
            .findOne({ clientPaymentId: input.clientPaymentId }, { session });
          if (dup) {
            const ord = await db
              .collection<OrderDoc>("orders")
              .findOne({ _id: dup.orderId }, { session });
            return { payment: dup, order: ord!, deduplicated: true };
          }
        }

        const ordersCol = db.collection<OrderDoc>("orders");
        const order = await ordersCol.findOne({ _id: orderId }, { session });
        if (!order) throw new HttpError(404, "Order not found");
        if (order.kitchenStatus === "cancelled") {
          throw new HttpError(409, "Cannot capture payment for a cancelled order");
        }
        if (order.kitchenStatus === "held") {
          throw new HttpError(409, "Place held order before capturing payment");
        }
        if (
          order.paymentStatus === "paid" ||
          order.paymentStatus === "refunded" ||
          order.paymentStatus === "voided"
        ) {
          throw new HttpError(409, `Order is already ${order.paymentStatus}`);
        }

        const remainingCents = order.totalCents - order.paidCents;
        if (remainingCents <= 0) {
          throw new HttpError(409, "Order has no remaining balance");
        }

        let appliedCents: number;
        let tenderedCents: number;
        let changeCents: number;
        let closesOrder: boolean;

        if (input.method === "cash") {
          const cashTender = input.tenderedCents ?? input.amountCents;
          const calc = computeCashPayment(remainingCents, cashTender);
          appliedCents = calc.amountCents;
          tenderedCents = calc.tenderedCents;
          changeCents = calc.changeCents;
          closesOrder = calc.closesOrder;
        } else {
          // Reject non-cash over-tender immediately with 400.
          const nonCashTender = input.tenderedCents ?? input.amountCents;
          if (input.amountCents > remainingCents || nonCashTender > remainingCents) {
            throw new HttpError(400, "Non-cash over-tender is not allowed");
          }
          appliedCents = input.amountCents;
          tenderedCents = input.amountCents;
          changeCents = 0;
          closesOrder = appliedCents === remainingCents;
        }

        // Atomic balance guard prevents concurrent closing tenders from exceeding totalCents.
        const maxPriorPaid = order.totalCents - appliedCents;
        const nextStatus = closesOrder ? "paid" : "partially_paid";
        const updatedOrder = await ordersCol.findOneAndUpdate(
          {
            _id: orderId,
            paidCents: { $lte: maxPriorPaid },
            paymentStatus: { $in: ["unpaid", "partially_paid"] },
          },
          {
            $inc: { paidCents: appliedCents },
            $set: {
              paymentStatus: nextStatus,
              updatedAt: now,
              ...(closesOrder ? { paidAt: now } : {}),
            },
          },
          { session, returnDocument: "after" }
        );
        if (!updatedOrder) {
          throw new HttpError(409, "Concurrent payment exceeds order total");
        }

        const paymentId = new ObjectId();
        const payment: PaymentDoc = {
          _id: paymentId,
          orderId,
          ...(input.clientPaymentId ? { clientPaymentId: input.clientPaymentId } : {}),
          method: input.method,
          amountCents: appliedCents,
          tenderedCents,
          changeCents,
          refundedCents: 0,
          ...(input.ref ? { ref: input.ref } : {}),
          type: "charge",
          createdBy: auth.session.userId,
          createdAt: now,
        };

        await db.collection<PaymentDoc>("payments").insertOne(payment, { session });
        await bumpDomainRev(db, "orders", session);
        await recordAudit(
          db,
          {
            actorId: auth.session.userId,
            actorRole: auth.session.role,
            action: "payment.captured",
            entityType: "order",
            entityId: orderId.toHexString(),
            after: {
              paymentId: paymentId.toHexString(),
              method: payment.method,
              amountCents: appliedCents,
              changeCents,
              paymentStatus: updatedOrder.paymentStatus,
            },
          },
          session
        );

        return { payment, order: updatedOrder, deduplicated: false };
      });
    } catch (err) {
      if (
        input.clientPaymentId &&
        err &&
        typeof err === "object" &&
        (err as { code?: number }).code === 11000
      ) {
        const existingPay = await auth.db
          .collection<PaymentDoc>("payments")
          .findOne({ clientPaymentId: input.clientPaymentId });
        if (existingPay) {
          const ord = await auth.db
            .collection<OrderDoc>("orders")
            .findOne({ _id: existingPay.orderId });
          return NextResponse.json({
            deduplicated: true,
            payment: {
              id: existingPay._id.toHexString(),
              orderId: existingPay.orderId.toHexString(),
              method: existingPay.method,
              amountCents: existingPay.amountCents,
              tenderedCents: existingPay.tenderedCents,
              changeCents: existingPay.changeCents,
              type: existingPay.type,
            },
            order: ord
              ? {
                  id: ord._id.toHexString(),
                  orderNumber: ord.orderNumber,
                  paidCents: ord.paidCents,
                  totalCents: ord.totalCents,
                  paymentStatus: ord.paymentStatus,
                  paidAt: ord.paidAt?.toISOString(),
                }
              : null,
          });
        }
      }
      throw err;
    }

    return NextResponse.json(
      {
        deduplicated: result.deduplicated,
        payment: {
          id: result.payment._id.toHexString(),
          orderId: result.payment.orderId.toHexString(),
          method: result.payment.method,
          amountCents: result.payment.amountCents,
          tenderedCents: result.payment.tenderedCents,
          changeCents: result.payment.changeCents,
          type: result.payment.type,
        },
        order: {
          id: result.order._id.toHexString(),
          orderNumber: result.order.orderNumber,
          paidCents: result.order.paidCents,
          totalCents: result.order.totalCents,
          paymentStatus: result.order.paymentStatus,
          paidAt: result.order.paidAt?.toISOString(),
        },
      },
      { status: result.deduplicated ? 200 : 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
