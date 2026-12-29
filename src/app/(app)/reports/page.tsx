"use client";

import { useEffect, useState } from "react";
import {
  Banknote,
  BarChart3,
  CalendarDays,
  CreditCard,
  Download,
  QrCode,
  ReceiptText,
  TrendingDown,
  TrendingUp,
  Trophy,
  Wallet,
} from "lucide-react";
import { useAppContext } from "@/components/Shell.tsx";
import { EmptyState, FoodSticker, PageHead } from "@/components/ui.tsx";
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

const WINDOWS = [
  { value: "7", label: "7d", emoji: "" },
  { value: "30", label: "30d", emoji: "" },
  { value: "90", label: "90d", emoji: "" },
];

const METHOD_META: Record<string, { emoji: string; icon: React.ComponentType<{ className?: string }>; bg: string }> = {
  cash: { emoji: "", icon: Banknote, bg: "var(--tile-3)" },
  card: { emoji: "", icon: CreditCard, bg: "var(--tile-5)" },
  upi: { emoji: "", icon: QrCode, bg: "var(--tile-4)" },
  wallet: { emoji: "", icon: Wallet, bg: "var(--tile-6)" },
};

const MEDALS = ["1", "2", "3"];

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

  const stats = report
    ? [
        {
          key: "net",
          emoji: "",
          icon: TrendingUp,
          label: "Net",
          value: formatMoney(report.summary.netSalesCents, report.currency),
          bg: "var(--tile-6)",
          rotate: "",
        },
        {
          key: "gross",
          emoji: "",
          icon: Banknote,
          label: "Gross",
          value: formatMoney(report.summary.grossSalesCents, report.currency),
          bg: "var(--tile-3)",
          rotate: "",
        },
        {
          key: "refunds",
          emoji: "",
          icon: TrendingDown,
          label: "Refunds",
          value: formatMoney(report.summary.refundsCents, report.currency),
          bg: "var(--tile-4)",
          rotate: "",
        },
        {
          key: "orders",
          emoji: "",
          icon: ReceiptText,
          label: "Orders",
          value: String(report.summary.orderCount),
          bg: "var(--tile-5)",
          rotate: "",
        },
      ]
    : [];

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4">
      <PageHead icon={BarChart3} emoji="" title="Reports" hint={report ? `All amounts in ${report.timezone}` : `All amounts in ${settings.timezone}`}>
        <div className="sticker-card flex rounded-full p-1" role="group" aria-label="Report window">
          {WINDOWS.map((w) => (
            <button
              key={w.value}
              type="button"
              aria-pressed={days === w.value}
              aria-label={`Last ${w.value} days`}
              onClick={() => setDays(w.value)}
              className={`flex min-h-[40px] items-center gap-1 rounded-full border-2 px-3 text-xs font-extrabold ${
                days === w.value
                  ? "border-transparent bg-navy text-ivory shadow"
                  : "border-transparent text-muted"
              }`}
            >
              <span aria-hidden="true">{w.emoji}</span>
              {w.label}
            </button>
          ))}
        </div>
        <a
          href={`/api/reports?days=${days}&format=csv`}
          className="sticker-btn inline-flex min-h-[48px] items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-black text-white"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          CSV
        </a>
      </PageHead>

      {error && (
        <div role="alert" className="sticker-card flex items-center gap-2 bg-[#FEE2E2] px-3 py-2 text-sm font-bold text-[#991B1B]">
           {error}
        </div>
      )}

      {!report && !error && (
        <div className="sticker-card">
          <EmptyState emoji="" title="Crunching numbers…" />
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {stats.map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.key} className={`sticker-card p-4 ${s.key === "net" ? "bg-navy lg:col-span-2" : ""}`} style={s.key === "net" ? undefined : { backgroundColor: s.bg }}>
                  <div className="flex items-center justify-between">
                    <span className="text-2xl" aria-hidden="true">{s.emoji}</span>
                    <Icon className={`h-5 w-5 ${s.key === "net" ? "text-gold" : "text-ink"}`} aria-hidden="true" />
                  </div>
                  <div className={`mt-2 text-xs font-black uppercase tracking-wide ${s.key === "net" ? "text-ivory/55" : "text-muted"}`}>{s.label}</div>
                  <div className={`mt-0.5 break-words font-black ${s.key === "net" ? "font-display text-3xl text-ivory" : "text-xl text-ink"}`}>{s.value}</div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="sticker-card flex items-center justify-between gap-3 p-4">
              <span>
                <span className="block text-xs font-black uppercase tracking-wide text-muted">Tax collected</span>
                <span className="font-display mt-0.5 block text-xl font-extrabold text-ink">{formatMoney(report.summary.taxCollectedCents, report.currency)}</span>
              </span>
              <Banknote className="h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
            </div>
            <div className="sticker-card flex items-center justify-between gap-3 p-4">
              <span>
                <span className="block text-xs font-black uppercase tracking-wide text-muted">Discounts given</span>
                <span className="font-display mt-0.5 block text-xl font-extrabold text-ink">{formatMoney(report.summary.discountTotalCents, report.currency)}</span>
              </span>
              <TrendingDown className="h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="sticker-card p-4">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-black text-ink">
                <CalendarDays className="h-5 w-5 text-primary" aria-hidden="true" />
                Daily net 
              </h2>
              {report.byDay.length === 0 ? (
                <EmptyState emoji="" title="No sales yet" hint="No payments in this window" />
              ) : (
                <div className="space-y-2.5">
                  {report.byDay.map((d) => (
                    <div key={d.day} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between font-bold">
                        <span className="text-ink">{d.day}</span>
                        <span className="sticker-badge bg-canvas px-2 py-0.5 font-black text-ink">
                          {formatMoney(d.netSalesCents, report.currency)}
                        </span>
                      </div>
                      <div className="h-3.5 w-full rounded-full border border-border-subtle bg-neutral-btn">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-primary to-gold"
                          style={{
                            width: `${Math.max(
                              3,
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

            <div className="sticker-card p-4">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-black text-ink">
                <Wallet className="h-5 w-5 text-primary" aria-hidden="true" />
                How they pay 
              </h2>
              {report.byMethod.length === 0 ? (
                <EmptyState emoji="" title="No payments yet" hint="No payments in this window" />
              ) : (
                <div className="space-y-2.5">
                  {report.byMethod.map((m) => {
                    const meta = METHOD_META[m.method] ?? { emoji: "", icon: Banknote, bg: "var(--tile-1)" };
                    const Icon = meta.icon;
                    return (
                      <div key={m.method} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between font-bold">
                          <span className="flex items-center gap-1.5 uppercase text-ink">
                            <span
                              className="sticker-badge flex h-7 w-7 items-center justify-center text-sm"
                              style={{ backgroundColor: meta.bg }}
                              aria-hidden="true"
                            >
                              {meta.emoji}
                            </span>
                            <Icon className="h-4 w-4" aria-hidden="true" />
                            {m.method}
                            <span className="sticker-badge bg-navy px-1.5 py-0.5 text-[10px] font-black text-gold">
                              ×{m.count}
                            </span>
                          </span>
                          <span className="sticker-badge bg-canvas px-2 py-0.5 font-black text-ink">
                            {formatMoney(m.netSalesCents, report.currency)}
                          </span>
                        </div>
                        <div className="h-3.5 w-full rounded-full border border-border-subtle bg-neutral-btn">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{
                              width: `${Math.max(
                                3,
                                Math.round((Math.max(0, m.netSalesCents) / maxMethodNet) * 100)
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="sticker-card p-4">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-black text-ink">
              <Trophy className="h-5 w-5 text-primary" aria-hidden="true" />
              Top dishes 
            </h2>
            {report.topItems.length === 0 ? (
              <EmptyState emoji="" title="Nothing sold yet" hint="Dishes will show up here" />
            ) : (
              <ul className="space-y-2">
                {report.topItems.map((item, i) => (
                  <li
                    key={item.name}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-canvas px-3 py-2"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="font-display flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-gold/40 text-sm font-semibold text-primary" aria-hidden="true">{MEDALS[i] ?? i + 1}</span>
                      {i >= 3 && <FoodSticker name={item.name} className="text-xl" />}
                      <span className="truncate text-sm font-extrabold text-ink">{item.name}</span>
                      <span className="sticker-badge shrink-0 bg-gold px-1.5 py-0.5 text-xs font-black text-coal">
                        ×{item.qty}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-black text-ink">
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
