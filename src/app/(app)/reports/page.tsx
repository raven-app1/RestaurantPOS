"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { useAppContext } from "@/components/Shell.tsx";
import { formatMoney } from "@/lib/money.ts";

// ponytail: simple SVG/CSS bars on /reports in v1; add dynamically imported chart library only if complex analytics requested.

interface ReportData {
  timezone: string;
  currency: string;
  summary: {
    grossSalesCents: number;
    refundsCents: number;
    netSalesCents: number;
    orderCount: number;
    taxCollectedCents: number;
    discountTotalCents: number;
  };
  byDay: Array<{
    day: string;
    chargesCents: number;
    refundsCents: number;
    netSalesCents: number;
  }>;
  byMethod: Array<{
    method: string;
    netSalesCents: number;
    count: number;
  }>;
  topItems: Array<{
    name: string;
    qty: number;
    revenueCents: number;
  }>;
}

export default function ReportsPage() {
  const { settings } = useAppContext();
  const [days, setDays] = useState("30");
  const [report, setReport] = useState<ReportData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch(`/api/reports?days=${days}`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as ReportData & { error?: string };
        if (!active) return;
        if (!res.ok) {
          setError(data.error ?? "Unable to load report");
          return;
        }
        setError(null);
        setReport(data);
      })
      .catch(() => {
        if (active) setError("Network error loading report");
      });
    return () => {
      active = false;
    };
  }, [days]);

  const maxDayNet = Math.max(
    1,
    ...(report?.byDay.map((d) => Math.max(0, d.netSalesCents)) ?? [1])
  );
  const maxMethodNet = Math.max(
    1,
    ...(report?.byMethod.map((m) => Math.max(0, m.netSalesCents)) ?? [1])
  );

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F172A]">Reports</h1>
          <p className="text-xs text-[#64748B]">
            Net sales (charges minus refunds) grouped by {report?.timezone ?? settings.timezone}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Report window"
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-sm"
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
          <a
            href={`/api/reports?days=${days}&format=csv`}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-[#FFFFFF]"
          >
            <Download className="h-4 w-4" />
            CSV
          </a>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-[#FEE2E2] px-3 py-2 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm">
              <div className="text-xs text-[#64748B]">Net Sales</div>
              <div className="mt-1 text-xl font-bold text-[#0F172A]">
                {formatMoney(report.summary.netSalesCents, report.currency)}
              </div>
            </div>
            <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm">
              <div className="text-xs text-[#64748B]">Gross Charges</div>
              <div className="mt-1 text-xl font-bold text-[#166534]">
                {formatMoney(report.summary.grossSalesCents, report.currency)}
              </div>
            </div>
            <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm">
              <div className="text-xs text-[#64748B]">Refunds</div>
              <div className="mt-1 text-xl font-bold text-[#991B1B]">
                {formatMoney(report.summary.refundsCents, report.currency)}
              </div>
            </div>
            <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm">
              <div className="text-xs text-[#64748B]">Orders</div>
              <div className="mt-1 text-xl font-bold text-[#0F172A]">
                {report.summary.orderCount}
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm">
              <h2 className="mb-3 text-sm font-bold text-[#0F172A]">Daily Net Sales</h2>
              {report.byDay.length === 0 ? (
                <p className="text-xs text-[#64748B]">No payments recorded in range.</p>
              ) : (
                <div className="space-y-2">
                  {report.byDay.map((d) => (
                    <div key={d.day} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-medium text-[#0F172A]">{d.day}</span>
                        <span>{formatMoney(d.netSalesCents, report.currency)}</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#F3F4F6]">
                        <div
                          className="h-2 rounded-full bg-[#2563EB]"
                          style={{
                            width: `${Math.max(
                              2,
                              Math.round((Math.max(0, d.netSalesCents) / maxDayNet) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm">
              <h2 className="mb-3 text-sm font-bold text-[#0F172A]">By Payment Method</h2>
              {report.byMethod.length === 0 ? (
                <p className="text-xs text-[#64748B]">No payments recorded in range.</p>
              ) : (
                <div className="space-y-2">
                  {report.byMethod.map((m) => (
                    <div key={m.method} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-medium uppercase text-[#0F172A]">
                          {m.method} ({m.count})
                        </span>
                        <span>{formatMoney(m.netSalesCents, report.currency)}</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#F3F4F6]">
                        <div
                          className="h-2 rounded-full bg-[#22C55E]"
                          style={{
                            width: `${Math.max(
                              2,
                              Math.round((Math.max(0, m.netSalesCents) / maxMethodNet) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-[#0F172A]">Top Items</h2>
            {report.topItems.length === 0 ? (
              <p className="text-xs text-[#64748B]">No sold items in range.</p>
            ) : (
              <ul className="divide-y divide-[#E5E7EB] text-sm">
                {report.topItems.map((item) => (
                  <li key={item.name} className="flex justify-between py-2">
                    <span className="text-[#0F172A]">
                      {item.name} <span className="text-xs text-[#64748B]">({item.qty})</span>
                    </span>
                    <span className="font-semibold">
                      {formatMoney(item.revenueCents, report.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
