import { NextResponse } from "next/server";
import { handleRouteError, parseCsvCell, requireApiAuth } from "@/lib/api.ts";
import type { OrderDoc, PaymentDoc, SettingsDoc } from "@/lib/db.ts";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "reports:read" });
    if (auth.error) return auth.error;

    const url = new URL(req.url);
    const daysParam = Number(url.searchParams.get("days") ?? "30");
    const days = Number.isFinite(daysParam)
      ? Math.min(Math.max(Math.floor(daysParam), 1), 365)
      : 30;
    const format = url.searchParams.get("format");

    const fromParam = url.searchParams.get("from");
    const toParam = url.searchParams.get("to");
    const toDate = toParam ? new Date(toParam) : new Date();
    const fromDate = fromParam
      ? new Date(fromParam)
      : new Date(toDate.getTime() - days * 24 * 60 * 60 * 1000);

    const settings = await auth.db
      .collection<SettingsDoc>("settings")
      .findOne({ _id: "default" });
    const timezone = settings?.timezone || "UTC";

    const [byDay, byMethod, orderStats, topItems] = await Promise.all([
      auth.db
        .collection<PaymentDoc>("payments")
        .aggregate<{
          _id: string;
          chargesCents: number;
          refundsCents: number;
          netSalesCents: number;
        }>([
          { $match: { createdAt: { $gte: fromDate, $lte: toDate } } },
          {
            $group: {
              _id: {
                $dateToString: {
                  format: "%Y-%m-%d",
                  date: "$createdAt",
                  timezone,
                },
              },
              chargesCents: {
                $sum: {
                  $cond: [{ $eq: ["$type", "charge"] }, "$amountCents", 0],
                },
              },
              refundsCents: {
                $sum: {
                  $cond: [{ $eq: ["$type", "refund"] }, "$amountCents", 0],
                },
              },
              netSalesCents: {
                $sum: {
                  $cond: [
                    { $eq: ["$type", "refund"] },
                    { $multiply: ["$amountCents", -1] },
                    "$amountCents",
                  ],
                },
              },
            },
          },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
      auth.db
        .collection<PaymentDoc>("payments")
        .aggregate<{
          _id: string;
          chargesCents: number;
          refundsCents: number;
          netSalesCents: number;
          count: number;
        }>([
          { $match: { createdAt: { $gte: fromDate, $lte: toDate } } },
          {
            $group: {
              _id: "$method",
              chargesCents: {
                $sum: {
                  $cond: [{ $eq: ["$type", "charge"] }, "$amountCents", 0],
                },
              },
              refundsCents: {
                $sum: {
                  $cond: [{ $eq: ["$type", "refund"] }, "$amountCents", 0],
                },
              },
              netSalesCents: {
                $sum: {
                  $cond: [
                    { $eq: ["$type", "refund"] },
                    { $multiply: ["$amountCents", -1] },
                    "$amountCents",
                  ],
                },
              },
              count: { $sum: 1 },
            },
          },
          { $sort: { netSalesCents: -1 } },
        ])
        .toArray(),
      auth.db
        .collection<OrderDoc>("orders")
        .aggregate<{
          orderCount: number;
          taxCollectedCents: number;
          discountTotalCents: number;
        }>([
          {
            $match: {
              createdAt: { $gte: fromDate, $lte: toDate },
              kitchenStatus: { $ne: "cancelled" },
            },
          },
          {
            $group: {
              _id: null,
              orderCount: { $sum: 1 },
              taxCollectedCents: { $sum: "$taxCents" },
              discountTotalCents: { $sum: "$discountCents" },
            },
          },
        ])
        .toArray(),
      auth.db
        .collection<OrderDoc>("orders")
        .aggregate<{ _id: string; qty: number; revenueCents: number }>([
          {
            $match: {
              createdAt: { $gte: fromDate, $lte: toDate },
              kitchenStatus: { $ne: "cancelled" },
            },
          },
          { $unwind: "$items" },
          {
            $group: {
              _id: "$items.name",
              qty: { $sum: "$items.qty" },
              revenueCents: {
                $sum: { $multiply: ["$items.unitPriceCents", "$items.qty"] },
              },
            },
          },
          { $sort: { revenueCents: -1 } },
          { $limit: 10 },
        ])
        .toArray(),
    ]);

    const grossSalesCents = byDay.reduce((sum, d) => sum + d.chargesCents, 0);
    const refundsCents = byDay.reduce((sum, d) => sum + d.refundsCents, 0);
    const netSalesCents = grossSalesCents - refundsCents;

    if (format === "csv") {
      const header = ["date", "charges_cents", "refunds_cents", "net_sales_cents"];
      const lines = [
        header.join(","),
        ...byDay.map((d) =>
          [
            parseCsvCell(d._id),
            parseCsvCell(d.chargesCents),
            parseCsvCell(d.refundsCents),
            parseCsvCell(d.netSalesCents),
          ].join(",")
        ),
      ];
      return new NextResponse(lines.join("\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="restropos-report.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({
      timezone,
      currency: settings?.currency ?? "USD",
      range: { from: fromDate.toISOString(), to: toDate.toISOString() },
      summary: {
        grossSalesCents,
        refundsCents,
        netSalesCents,
        orderCount: orderStats[0]?.orderCount ?? 0,
        taxCollectedCents: orderStats[0]?.taxCollectedCents ?? 0,
        discountTotalCents: orderStats[0]?.discountTotalCents ?? 0,
      },
      byDay: byDay.map((d) => ({
        day: d._id,
        chargesCents: d.chargesCents,
        refundsCents: d.refundsCents,
        netSalesCents: d.netSalesCents,
      })),
      byMethod: byMethod.map((m) => ({
        method: m._id,
        chargesCents: m.chargesCents,
        refundsCents: m.refundsCents,
        netSalesCents: m.netSalesCents,
        count: m.count,
      })),
      topItems: topItems.map((i) => ({
        name: i._id,
        qty: i.qty,
        revenueCents: i.revenueCents,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
