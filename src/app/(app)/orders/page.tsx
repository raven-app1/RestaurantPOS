"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Armchair,
  Banknote,
  Bike,
  ChefHat,
  Clock,
  Flame,
  PauseCircle,
  Play,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Sparkles,
  Undo2,
  X,
  XCircle,
} from "lucide-react";
import { useAppContext } from "@/components/Shell.tsx";
import { PaymentModal, type RecordedPayment } from "@/components/PaymentModal.tsx";
import { ReceiptPrint, type ReceiptData } from "@/components/ReceiptPrint.tsx";
import { EmptyState, FoodSticker, KitchenPill, PageHead, PayPill } from "@/components/ui.tsx";
import { createClientId } from "@/lib/offline-queue.ts";
import { formatMoney } from "@/lib/money.ts";
import type { KitchenStatus, PaymentStatus } from "@/lib/status.ts";

interface OrderSummary {
  id: string;
  orderNumber: number;
  type: string;
  tableCode?: string;
  kitchenStatus: KitchenStatus;
  paymentStatus: PaymentStatus;
  subtotalCents: number;
  discountCents: number;
  serviceChargeCents: number;
  taxCents: number;
  taxBpsSnapshot: number;
  totalCents: number;
  paidCents: number;
  createdAt: string;
  items: Array<{
    name: string;
    qty: number;
    unitPriceCents: number;
    modifiers: Array<{ name: string; priceDeltaCents: number }>;
    note: string;
    kitchenBatch: number;
  }>;
}

const STATUS_FILTERS: Array<{
  value: string;
  label: string;
  emoji: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: "", label: "All", emoji: "✨", icon: Sparkles },
  { value: "new", label: "New", emoji: "🆕", icon: Sparkles },
  { value: "preparing", label: "Cooking", emoji: "👨‍🍳", icon: ChefHat },
  { value: "ready", label: "Ready", emoji: "🔔", icon: Flame },
  { value: "served", label: "Served", emoji: "✓", icon: Play },
  { value: "held", label: "Held", emoji: "⏸️", icon: PauseCircle },
  { value: "cancelled", label: "Gone", emoji: "🚫", icon: XCircle },
];

export default function OrdersPage() {
  const { settings, ordersRev, onlineState, triggerSync, hasCap } = useAppContext();
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);

  const [selected, setSelected] = useState<OrderSummary | null>(null);
  const [payments, setPayments] = useState<RecordedPayment[]>([]);
  const [payOpen, setPayOpen] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  const [refundReason, setRefundReason] = useState("");
  const [refundRestock, setRefundRestock] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelRestock, setCancelRestock] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOrders = useCallback(
    async (cursor?: string | null, append = false) => {
      try {
        const params = new URLSearchParams({ limit: "25" });
        if (query.trim()) params.set("q", query.trim());
        if (statusFilter) params.set("kitchenStatus", statusFilter);
        if (cursor) params.set("cursor", cursor);
        const res = await fetch(`/api/orders?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          orders: OrderSummary[];
          nextCursor: string | null;
        };
        setOrders((prev) => (append ? [...prev, ...data.orders] : data.orders));
        setNextCursor(data.nextCursor);
      } finally {
        setLoading(false);
      }
    },
    [query, statusFilter]
  );

  useEffect(() => {
    void loadOrders();
  }, [loadOrders, ordersRev]);

  async function openDetail(order: OrderSummary) {
    setNotice(null);
    setSelected(order);
    const res = await fetch(`/api/orders/${order.id}`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as {
        order: OrderSummary;
        payments: RecordedPayment[];
      };
      setSelected(data.order);
      setPayments(data.payments);
    }
  }

  async function updateStatus(orderId: string, status: KitchenStatus, reason?: string, restock?: boolean) {
    setNotice(null);
    const res = await fetch(`/api/orders/${orderId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, ...(reason ? { reason } : {}), ...(restock ? { restock } : {}) }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setNotice(data.error ?? "Status update failed");
      return;
    }
    setCancelReason("");
    setCancelRestock(false);
    await triggerSync();
    await loadOrders();
    if (selected && selected.id === orderId) {
      await openDetail(selected);
    }
  }

  async function issueRefund(payment: RecordedPayment) {
    if (!selected) return;
    const refundable = payment.amountCents - payment.refundedCents;
    if (refundable <= 0) return;
    if (!refundReason.trim()) {
      setNotice("Enter a refund reason.");
      return;
    }
    setNotice(null);
    const res = await fetch(`/api/orders/${selected.id}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        paymentId: payment.id,
        amountCents: refundable,
        reason: refundReason.trim(),
        restock: refundRestock,
        clientPaymentId: createClientId("ref"),
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setNotice(data.error ?? "Refund failed");
      return;
    }
    setRefundReason("");
    setRefundRestock(false);
    await triggerSync();
    await loadOrders();
    await openDetail(selected);
  }

  function printOrder(order: OrderSummary) {
    setReceipt({
      businessName: settings.name,
      footer: settings.receiptFooter,
      currency: settings.currency,
      orderNumber: order.orderNumber,
      type: order.type,
      tableCode: order.tableCode,
      createdAt: order.createdAt,
      items: order.items,
      subtotalCents: order.subtotalCents,
      discountCents: order.discountCents,
      serviceChargeCents: order.serviceChargeCents,
      taxCents: order.taxCents,
      taxBpsSnapshot: order.taxBpsSnapshot,
      totalCents: order.totalCents,
      payments,
    });
    setTimeout(() => window.print(), 60);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <PageHead emoji="🧾" title="Orders" hint="Tap a ticket 👇">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#77675A]" aria-hidden="true" />
          <input
            type="search"
            aria-label="Search orders"
            placeholder="🔍 #104 · T8"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="sticker-card min-h-[48px] w-44 rounded-full py-2 pl-10 pr-3 text-sm font-bold sm:w-52"
          />
        </div>
      </PageHead>

      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter by kitchen status">
        {STATUS_FILTERS.map((f) => {
          const Icon = f.icon;
          const active = statusFilter === f.value;
          return (
            <button
              key={f.value || "all"}
              type="button"
              aria-pressed={active}
              onClick={() => setStatusFilter(f.value)}
              className={`flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-full border-2 px-3.5 text-xs font-extrabold ${
                active
                  ? "-rotate-1 border-[#26221F] bg-[#FFC531] text-[#26221F] shadow-[3px_3px_0_#26221F]"
                  : "sticker-btn bg-[#FFFFFF] text-[#26221F]"
              }`}
            >
              <span aria-hidden="true">{f.emoji}</span>
              <Icon className="h-4 w-4" aria-hidden="true" />
              {f.label}
            </button>
          );
        })}
      </div>

      {notice && (
        <div role="alert" className="sticker-card flex items-center gap-2 bg-[#FEE2E2] px-3 py-2 text-sm font-bold text-[#991B1B]">
          ⚠️ {notice}
        </div>
      )}

      {loading ? (
        <div className="sticker-card">
          <EmptyState emoji="🧾" title="Loading orders…" />
        </div>
      ) : orders.length === 0 ? (
        <div className="sticker-card">
          <EmptyState emoji="🕳️" title="No orders here" hint="Try another search or filter" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {orders.map((order) => {
            const TypeIcon =
              order.type === "delivery" ? Bike : order.type === "takeaway" ? ShoppingBag : Armchair;
            const itemCount = order.items.reduce((s, i) => s + i.qty, 0);
            return (
              <button
                key={order.id}
                type="button"
                onClick={() => void openDetail(order)}
                aria-label={`Order ${order.orderNumber}, ${order.tableCode ?? order.type}, ${formatMoney(order.totalCents, settings.currency)}`}
                className="sticker-tile pop-in rounded-3xl bg-[#FFFFFF] p-4 text-left"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="sticker-badge -rotate-2 bg-[#26221F] px-2.5 py-1 text-lg font-black text-[#FFC531]">
                    #{order.orderNumber}
                  </span>
                  <span className="flex flex-col items-end gap-1.5">
                    <KitchenPill status={order.kitchenStatus} />
                    <PayPill status={order.paymentStatus} />
                  </span>
                </div>

                <div className="mt-3 flex items-center gap-2 text-sm font-extrabold text-[#26221F]">
                  <TypeIcon className="h-4 w-4 text-[#E8501E]" aria-hidden="true" />
                  {order.tableCode ?? order.type.replace("_", " ")}
                  <span className="ml-auto flex items-center gap-1 text-xs font-bold text-[#77675A]">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    {new Date(order.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  </span>
                </div>

                <div className="mt-2 flex items-center gap-1" aria-hidden="true">
                  {order.items.slice(0, 5).map((item, i) => (
                    <FoodSticker key={i} name={item.name} className="text-2xl" />
                  ))}
                  {order.items.length > 5 && (
                    <span className="text-xs font-black text-[#77675A]">+{order.items.length - 5}</span>
                  )}
                </div>

                <div className="mt-3 flex items-center justify-between border-t-2 border-dashed border-[#EBD9BE] pt-3">
                  <span className="text-xs font-bold text-[#77675A]">
                    🍽️ ×{itemCount}
                  </span>
                  <span className="sticker-badge bg-[#FFC531] px-2.5 py-1 text-base font-black text-[#26221F]">
                    {formatMoney(order.totalCents, settings.currency)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {nextCursor && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => void loadOrders(nextCursor, true)}
            className="sticker-btn min-h-[48px] rounded-full bg-[#FFC531] px-6 text-sm font-black text-[#26221F]"
          >
            ➕ More orders
          </button>
        </div>
      )}

      {/* Detail Modal */}
      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-detail-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#26221F]/60 p-4"
        >
          <div className="sticker-card pop-in max-h-[90vh] w-full max-w-lg overflow-y-auto p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="order-detail-title" className="sticker-badge -rotate-2 bg-[#26221F] px-2.5 py-1 text-lg font-black text-[#FFC531]">
                    #{selected.orderNumber}
                  </h2>
                  <KitchenPill status={selected.kitchenStatus} />
                  <PayPill status={selected.paymentStatus} />
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-xs font-bold text-[#77675A]">
                  <Armchair className="h-3.5 w-3.5" aria-hidden="true" />
                  {selected.tableCode ? `Table ${selected.tableCode}` : selected.type.replace("_", " ")}
                  · {new Date(selected.createdAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close order details"
                onClick={() => setSelected(null)}
                className="sticker-btn flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full bg-[#FFFFFF] text-[#26221F]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <ul className="mt-4 space-y-2">
              {selected.items.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-center justify-between gap-3 rounded-2xl border-2 border-[#26221F] bg-[#FFF6E9] px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <FoodSticker name={item.name} className="text-2xl" />
                    <div className="min-w-0">
                      <span className="text-sm font-extrabold text-[#26221F]">
                        <span className="sticker-badge mr-1.5 bg-[#FFC531] px-1.5 py-0.5 text-xs font-black">{item.qty}×</span>
                        {item.name}
                      </span>
                      {item.kitchenBatch > 1 && (
                        <span className="sticker-badge ml-1.5 bg-[#DBEAFE] px-1.5 py-0.5 text-[10px] font-black text-[#C2410C]">
                          🔁{item.kitchenBatch}
                        </span>
                      )}
                      {item.modifiers.length > 0 && (
                        <div className="text-xs font-medium text-[#77675A]">
                          + {item.modifiers.map((m) => m.name).join(", ")}
                        </div>
                      )}
                      {item.note && (
                        <div className="text-xs font-bold text-[#9A3412]">📝 {item.note}</div>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 text-sm font-black text-[#26221F]">
                    {formatMoney(
                      (item.unitPriceCents +
                        item.modifiers.reduce((s, m) => s + m.priceDeltaCents, 0)) *
                        item.qty,
                      settings.currency
                    )}
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-3 space-y-1 text-sm font-bold">
              <div className="flex items-center justify-between text-[#77675A]">
                <span>💰 Total</span>
                <span className="sticker-badge bg-[#FFC531] px-2.5 py-1 font-black text-[#26221F]">
                  {formatMoney(selected.totalCents, settings.currency)}
                </span>
              </div>
              <div className="flex justify-between text-[#77675A]">
                <span>✓ Paid</span>
                <span>{formatMoney(selected.paidCents, settings.currency)}</span>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {selected.kitchenStatus === "held" && (
                <button
                  type="button"
                  onClick={() => void updateStatus(selected.id, "new")}
                  className="sticker-btn flex min-h-[48px] items-center gap-2 rounded-full bg-[#E8501E] px-4 text-sm font-black text-[#FFFFFF]"
                >
                  <Flame className="h-4 w-4" aria-hidden="true" /> Fire 🔥
                </button>
              )}
              {selected.kitchenStatus !== "cancelled" &&
                selected.kitchenStatus !== "served" &&
                hasCap("orders:create") && (
                  <Link
                    href={`/pos?orderId=${selected.id}`}
                    className="sticker-btn inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#FFFFFF] px-4 text-sm font-extrabold text-[#26221F]"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" /> Round-2
                  </Link>
                )}
              {selected.kitchenStatus !== "cancelled" &&
                selected.kitchenStatus !== "held" &&
                selected.paymentStatus !== "paid" &&
                selected.paymentStatus !== "refunded" &&
                selected.paymentStatus !== "voided" &&
                hasCap("payments:capture") && (
                  <button
                    type="button"
                    onClick={() => setPayOpen(true)}
                    className="sticker-btn flex min-h-[48px] items-center gap-2 rounded-full bg-[#149A4C] px-4 text-sm font-black text-[#FFFFFF]"
                  >
                    <Banknote className="h-4 w-4" aria-hidden="true" /> Pay 💰
                  </button>
                )}
              <button
                type="button"
                onClick={() => printOrder(selected)}
                className="sticker-btn flex min-h-[48px] items-center gap-2 rounded-full bg-[#FFFFFF] px-4 text-sm font-extrabold text-[#26221F]"
              >
                <Printer className="h-4 w-4" aria-hidden="true" /> 🖨️
              </button>
            </div>

            {notice && (
              <div role="alert" className="sticker-badge mt-3 bg-[#FEE2E2] px-3 py-2 text-xs font-bold text-[#991B1B]">
                ⚠️ {notice}
              </div>
            )}

            {selected.kitchenStatus !== "cancelled" &&
              selected.kitchenStatus !== "served" &&
              hasCap("orders:void") && (
                <div className="mt-4 space-y-2 rounded-2xl border-2 border-[#EF4444] bg-[#FEF2F2] p-3 shadow-[3px_3px_0_#EF4444]">
                  <div className="flex items-center gap-1.5 text-xs font-black text-[#991B1B]">
                    <XCircle className="h-4 w-4" aria-hidden="true" /> Cancel order 🚫
                  </div>
                  <input
                    type="text"
                    aria-label="Reason for cancellation"
                    placeholder="Why? (e.g. customer left)"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    className="min-h-[40px] w-full rounded-full border-2 border-[#26221F] bg-[#FFFFFF] px-3 text-xs font-bold"
                  />
                  {selected.kitchenStatus !== "new" &&
                    selected.kitchenStatus !== "held" && (
                      <label className="flex items-center gap-2 text-xs font-bold text-[#26221F]">
                        <input
                          type="checkbox"
                          checked={cancelRestock}
                          onChange={(e) => setCancelRestock(e.target.checked)}
                          className="h-4 w-4 accent-[#E8501E]"
                        />
                        ♻️ Restock instead of waste
                      </label>
                    )}
                  <button
                    type="button"
                    onClick={() =>
                      void updateStatus(
                        selected.id,
                        "cancelled",
                        cancelReason || "Cancelled by staff",
                        cancelRestock
                      )
                    }
                    className="sticker-btn min-h-[40px] rounded-full bg-[#EF4444] px-4 text-xs font-black text-[#FFFFFF]"
                  >
                    🚫 Confirm cancel
                  </button>
                </div>
              )}

            {payments.length > 0 && (
              <div className="mt-4 space-y-2 border-t-2 border-dashed border-[#EBD9BE] pt-3">
                <div className="text-xs font-black uppercase text-[#77675A]">🧾 Payments</div>
                {hasCap("payments:refund") && (
                  <div className="space-y-1.5 rounded-2xl bg-[#FFF6E9] p-2.5 text-xs">
                    <input
                      type="text"
                      aria-label="Refund reason"
                      placeholder="↩️ Refund reason (required)"
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      className="min-h-[38px] w-full rounded-full border-2 border-[#26221F] bg-[#FFFFFF] px-3 font-bold"
                    />
                    <label className="flex items-center gap-2 font-bold">
                      <input
                        type="checkbox"
                        checked={refundRestock}
                        onChange={(e) => setRefundRestock(e.target.checked)}
                        className="h-4 w-4 accent-[#E8501E]"
                      />
                      ♻️ Restock returned items
                    </label>
                  </div>
                )}
                {payments.map((p) => {
                  const refundable = p.amountCents - p.refundedCents;
                  return (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#26221F] bg-[#FFFFFF] px-3 py-2 text-xs font-bold"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="uppercase">{p.method}</span>
                        <span>
                          {p.type === "refund" ? "↩️ -" : ""}
                          {formatMoney(p.amountCents, settings.currency)}
                        </span>
                        {p.refundedCents > 0 && (
                          <span className="text-[#991B1B]">
                            (↩️ {formatMoney(p.refundedCents, settings.currency)})
                          </span>
                        )}
                      </div>
                      {p.type === "charge" &&
                        refundable > 0 &&
                        hasCap("payments:refund") && (
                          <button
                            type="button"
                            onClick={() => void issueRefund(p)}
                            className="sticker-btn flex min-h-[36px] items-center gap-1 rounded-full bg-[#FEE2E2] px-3 font-black text-[#991B1B]"
                          >
                            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                            {formatMoney(refundable, settings.currency)}
                          </button>
                        )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      <PaymentModal
        open={payOpen}
        order={selected}
        currency={settings.currency}
        isOffline={onlineState === "offline"}
        existingPayments={payments}
        onClose={() => setPayOpen(false)}
        onPaid={() => {
          void triggerSync();
          void loadOrders();
          if (selected) void openDetail(selected);
        }}
        onPrint={selected ? () => printOrder(selected) : undefined}
      />

      <ReceiptPrint receipt={receipt} />
    </div>
  );
}
