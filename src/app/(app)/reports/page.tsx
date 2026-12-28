"use client";

import { useEffect, useState } from "react";
import {
  Banknote,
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
  { value: "7", label: "7d", emoji: "📅" },
  { value: "30", label: "30d", emoji: "🗓️" },
  { value: "90", label: "90d", emoji: "📆" },
];

const METHOD_META: Record<string, { emoji: string; icon: React.ComponentType<{ className?: string }>; bg: string }> = {
  cash: { emoji: "💵", icon: Banknote, bg: "#DCFCE7" },
  card: { emoji: "💳", icon: CreditCard, bg: "#DBEAFE" },
  upi: { emoji: "📱", icon: QrCode, bg: "#FCE7F3" },
  wallet: { emoji: "👛", icon: Wallet, bg: "#FEF3C7" },
};

const MEDALS = ["🥇", "🥈", "🥉"];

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
          emoji: "💰",
          icon: TrendingUp,
          label: "Net",
          value: formatMoney(report.summary.netSalesCents, report.currency),
          bg: "#FFC531",
          rotate: "-rotate-1",
        },
        {
          key: "gross",
          emoji: "📈",
          icon: Banknote,
          label: "Gross",
          value: formatMoney(report.summary.grossSalesCents, report.currency),
          bg: "#DCFCE7",
          rotate: "rotate-1",
        },
        {
          key: "refunds",
          emoji: "↩️",
          icon: TrendingDown,
          label: "Refunds",
          value: formatMoney(report.summary.refundsCents, report.currency),
          bg: "#FEE2E2",
          rotate: "-rotate-1",
        },
        {
          key: "orders",
          emoji: "🧾",
          icon: ReceiptText,
          label: "Orders",
          value: String(report.summary.orderCount),
          bg: "#DBEAFE",
          rotate: "rotate-1",
        },
      ]
    : [];

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4">
      <PageHead emoji="📊" title="Reports" hint={report ? `🕐 ${report.timezone}` : `🕐 ${settings.timezone}`}>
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
                  ? "-rotate-1 border-[#26221F] bg-[#FFC531] text-[#26221F] shadow-[2px_2px_0_#26221F]"
                  : "border-transparent text-[#77675A]"
              }`}
            >
              <span aria-hidden="true">{w.emoji}</span>
              {w.label}
            </button>
          ))}
        </div>
        <a
          href={`/api/reports?days=${days}&format=csv`}
          className="sticker-btn inline-flex min-h-[48px] items-center gap-1.5 rounded-full bg-[#E8501E] px-4 text-sm font-black text-[#FFFFFF]"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          CSV
        </a>
      </PageHead>

      {error && (
        <div role="alert" className="sticker-card flex items-center gap-2 bg-[#FEE2E2] px-3 py-2 text-sm font-bold text-[#991B1B]">
          ⚠️ {error}
        </div>
      )}

      {!report && !error && (
        <div className="sticker-card">
          <EmptyState emoji="📊" title="Crunching numbers…" />
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {stats.map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.key} className={`sticker-card ${s.rotate} p-4`} style={{ backgroundColor: s.bg }}>
                  <div className="flex items-center justify-between">
                    <span className="text-2xl" aria-hidden="true">{s.emoji}</span>
                    <Icon className="h-5 w-5 text-[#26221F]" aria-hidden="true" />
                  </div>
                  <div className="mt-2 text-xs font-black uppercase tracking-wide text-[#77675A]">{s.label}</div>
                  <div className="mt-0.5 break-words text-xl font-black text-[#26221F]">{s.value}</div>
                </div>
              );
            })}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="sticker-card p-4">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-black text-[#26221F]">
                <CalendarDays className="h-5 w-5 text-[#E8501E]" aria-hidden="true" />
                Daily net 📅
              </h2>
              {report.byDay.length === 0 ? (
                <EmptyState emoji="📅" title="No sales yet" hint="No payments in this window" />
              ) : (
                <div className="space-y-2.5">
                  {report.byDay.map((d) => (
                    <div key={d.day} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between font-bold">
                        <span className="text-[#26221F]">{d.day}</span>
                        <span className="sticker-badge bg-[#FFF6E9] px-2 py-0.5 font-black text-[#26221F]">
                          {formatMoney(d.netSalesCents, report.currency)}
                        </span>
                      </div>
                      <div className="h-3.5 w-full rounded-full border-2 border-[#26221F] bg-[#FFEDCB]">
                        <div
                          className="h-full rounded-full bg-[#FFC531]"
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
              <h2 className="mb-3 flex items-center gap-2 text-sm font-black text-[#26221F]">
                <Wallet className="h-5 w-5 text-[#E8501E]" aria-hidden="true" />
                How they pay 💳
              </h2>
              {report.byMethod.length === 0 ? (
                <EmptyState emoji="💳" title="No payments yet" hint="No payments in this window" />
              ) : (
                <div className="space-y-2.5">
                  {report.byMethod.map((m) => {
                    const meta = METHOD_META[m.method] ?? { emoji: "💰", icon: Banknote, bg: "#FFEDCB" };
                    const Icon = meta.icon;
                    return (
                      <div key={m.method} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between font-bold">
                          <span className="flex items-center gap-1.5 uppercase text-[#26221F]">
                            <span
                              className="sticker-badge flex h-7 w-7 items-center justify-center text-sm"
                              style={{ backgroundColor: meta.bg }}
                              aria-hidden="true"
                            >
                              {meta.emoji}
                            </span>
                            <Icon className="h-4 w-4" aria-hidden="true" />
                            {m.method}
                            <span className="sticker-badge bg-[#26221F] px-1.5 py-0.5 text-[10px] font-black text-[#FFC531]">
                              ×{m.count}
                            </span>
                          </span>
                          <span className="sticker-badge bg-[#FFF6E9] px-2 py-0.5 font-black text-[#26221F]">
                            {formatMoney(m.netSalesCents, report.currency)}
                          </span>
                        </div>
                        <div className="h-3.5 w-full rounded-full border-2 border-[#26221F] bg-[#FFEDCB]">
                          <div
                            className="h-full rounded-full bg-[#E8501E]"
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
            <h2 className="mb-3 flex items-center gap-2 text-sm font-black text-[#26221F]">
              <Trophy className="h-5 w-5 text-[#E8501E]" aria-hidden="true" />
              Top dishes 🏆
            </h2>
            {report.topItems.length === 0 ? (
              <EmptyState emoji="🍽️" title="Nothing sold yet" hint="Dishes will show up here" />
            ) : (
              <ul className="space-y-2">
                {report.topItems.map((item, i) => (
                  <li
                    key={item.name}
                    className="flex items-center justify-between gap-3 rounded-2xl border-2 border-[#26221F] bg-[#FFF6E9] px-3 py-2"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="text-xl" aria-hidden="true">{MEDALS[i] ?? <FoodSticker name={item.name} className="text-2xl" />}</span>
                      {i >= 3 && <FoodSticker name={item.name} className="text-2xl" />}
                      <span className="truncate text-sm font-extrabold text-[#26221F]">{item.name}</span>
                      <span className="sticker-badge shrink-0 bg-[#FFC531] px-1.5 py-0.5 text-xs font-black text-[#26221F]">
                        ×{item.qty}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-black text-[#26221F]">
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
