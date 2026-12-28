"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Printer, Search, X } from "lucide-react";
import { useAppContext } from "@/components/Shell.tsx";
import { PaymentModal, type RecordedPayment } from "@/components/PaymentModal.tsx";
import { ReceiptPrint, type ReceiptData } from "@/components/ReceiptPrint.tsx";
import { createClientId } from "@/lib/offline-queue.ts";
import { formatMoney } from "@/lib/money.ts";
import {
  PAYMENT_STATUS_LABEL,
  STATUS_STYLE,
  type KitchenStatus,
  type PaymentStatus,
} from "@/lib/status.ts";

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F172A]">Recent Orders</h1>
          <p className="text-xs text-[#64748B]">Cursor-paginated history (max 50/page)</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="search"
              placeholder="#104 or T8"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-h-[44px] w-40 rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] pl-9 pr-3 text-sm"
            />
          </div>
          <select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-sm"
          >
            <option value="">All statuses</option>
            <option value="held">Held</option>
            <option value="new">New</option>
            <option value="preparing">Preparing</option>
            <option value="ready">Ready</option>
            <option value="served">Served</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      {notice && (
        <div
          role="alert"
          className="rounded-lg bg-[#FEE2E2] px-3 py-2 text-sm text-[#991B1B]"
        >
          {notice}
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-sm">
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-xs font-semibold uppercase text-[#64748B]">
            <tr>
              <th className="px-4 py-3">#</th>
              <th className="px-4 py-3">Table / Type</th>
              <th className="px-4 py-3">Total</th>
              <th className="px-4 py-3">Kitchen</th>
              <th className="px-4 py-3">Payment</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E7EB]">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#64748B]">
                  Loading orders...
                </td>
              </tr>
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#64748B]">
                  No orders found.
                </td>
              </tr>
            ) : (
              orders.map((order) => {
                const badge = STATUS_STYLE[order.kitchenStatus];
                return (
                  <tr key={order.id} className="hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3 font-bold text-[#0F172A]">
                      #{order.orderNumber}
                    </td>
                    <td className="px-4 py-3 text-[#0F172A]">
                      {order.tableCode ?? order.type.replace("_", " ")}
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#0F172A]">
                      {formatMoney(order.totalCents, settings.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className="inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold"
                        style={{ backgroundColor: badge.bgHex, color: badge.textHex }}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-[#64748B]">
                      {PAYMENT_STATUS_LABEL[order.paymentStatus]}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void openDetail(order)}
                        className="min-h-[36px] rounded-lg bg-[#F3F4F6] px-3 text-xs font-semibold text-[#0F172A]"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {nextCursor && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => void loadOrders(nextCursor, true)}
            className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-5 text-sm font-semibold text-[#0F172A]"
          >
            Load More
          </button>
        </div>
      )}

      {/* Detail Modal */}
      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-detail-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="order-detail-title" className="text-lg font-bold text-[#0F172A]">
                  Order #{selected.orderNumber}
                </h2>
                <p className="text-xs text-[#64748B]">
                  {selected.tableCode ? `Table ${selected.tableCode}` : selected.type} •{" "}
                  {new Date(selected.createdAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close order details"
                onClick={() => setSelected(null)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#64748B]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <ul className="mt-4 divide-y divide-[#E5E7EB] rounded-lg border border-[#E5E7EB] text-sm">
              {selected.items.map((item, idx) => (
                <li key={idx} className="flex justify-between px-3 py-2">
                  <div>
                    <span className="font-medium">
                      {item.qty}x {item.name}
                    </span>
                    {item.kitchenBatch > 1 && (
                      <span className="ml-2 rounded bg-[#DBEAFE] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8]">
                        Batch {item.kitchenBatch}
                      </span>
                    )}
                    {item.modifiers.length > 0 && (
                      <div className="text-xs text-[#64748B]">
                        {item.modifiers.map((m) => m.name).join(", ")}
                      </div>
                    )}
                    {item.note && (
                      <div className="text-xs text-[#9A3412]">Note: {item.note}</div>
                    )}
                  </div>
                  <span className="font-semibold">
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

            <div className="mt-3 space-y-1 text-sm">
              <div className="flex justify-between text-[#64748B]">
                <span>Total</span>
                <span className="font-bold text-[#0F172A]">
                  {formatMoney(selected.totalCents, settings.currency)}
                </span>
              </div>
              <div className="flex justify-between text-[#64748B]">
                <span>Paid</span>
                <span>{formatMoney(selected.paidCents, settings.currency)}</span>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {selected.kitchenStatus === "held" && (
                <button
                  type="button"
                  onClick={() => void updateStatus(selected.id, "new")}
                  className="min-h-[44px] rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-[#FFFFFF]"
                >
                  Fire to Kitchen
                </button>
              )}
              {selected.kitchenStatus !== "cancelled" &&
                selected.kitchenStatus !== "served" &&
                hasCap("orders:create") && (
                  <Link
                    href={`/pos?orderId=${selected.id}`}
                    className="inline-flex min-h-[44px] items-center rounded-lg bg-[#F3F4F6] px-4 text-sm font-semibold text-[#0F172A]"
                  >
                    Add Round-2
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
                    className="min-h-[44px] rounded-lg bg-[#22C55E] px-4 text-sm font-semibold text-[#FFFFFF]"
                  >
                    Collect Payment
                  </button>
                )}
              <button
                type="button"
                onClick={() => printOrder(selected)}
                className="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E5E7EB] px-4 text-sm font-semibold text-[#0F172A]"
              >
                <Printer className="h-4 w-4" />
                Print
              </button>
            </div>

            {selected.kitchenStatus !== "cancelled" &&
              selected.kitchenStatus !== "served" &&
              hasCap("orders:void") && (
                <div className="mt-4 space-y-2 rounded-lg border border-[#FEE2E2] bg-[#FEF2F2] p-3">
                  <div className="text-xs font-semibold text-[#991B1B]">Cancel Order</div>
                  <input
                    type="text"
                    placeholder="Reason for cancellation"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    className="min-h-[40px] w-full rounded border border-[#E5E7EB] bg-[#FFFFFF] px-2.5 text-xs"
                  />
                  {selected.kitchenStatus !== "new" &&
                    selected.kitchenStatus !== "held" && (
                      <label className="flex items-center gap-2 text-xs text-[#0F172A]">
                        <input
                          type="checkbox"
                          checked={cancelRestock}
                          onChange={(e) => setCancelRestock(e.target.checked)}
                        />
                        Restock ingredients instead of logging waste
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
                    className="min-h-[40px] rounded-lg bg-[#EF4444] px-3 text-xs font-semibold text-[#FFFFFF]"
                  >
                    Confirm Cancel
                  </button>
                </div>
              )}

            {payments.length > 0 && (
              <div className="mt-4 space-y-2 border-t border-[#E5E7EB] pt-3">
                <div className="text-xs font-semibold uppercase text-[#64748B]">
                  Payments Ledger
                </div>
                {hasCap("payments:refund") && (
                  <div className="space-y-1.5 rounded-lg bg-[#F8FAFC] p-2.5 text-xs">
                    <input
                      type="text"
                      placeholder="Refund reason (required for refund)"
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      className="min-h-[38px] w-full rounded border border-[#E5E7EB] bg-[#FFFFFF] px-2.5"
                    />
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={refundRestock}
                        onChange={(e) => setRefundRestock(e.target.checked)}
                      />
                      Restock returned ingredients (default logs waste)
                    </label>
                  </div>
                )}
                {payments.map((p) => {
                  const refundable = p.amountCents - p.refundedCents;
                  return (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold uppercase">
                          {p.type === "refund" ? "Refund " : ""}
                          {p.method}
                        </span>{" "}
                        <span>
                          {p.type === "refund" ? "-" : ""}
                          {formatMoney(p.amountCents, settings.currency)}
                        </span>
                        {p.refundedCents > 0 && (
                          <span className="ml-2 text-[#991B1B]">
                            (Refunded {formatMoney(p.refundedCents, settings.currency)})
                          </span>
                        )}
                      </div>
                      {p.type === "charge" &&
                        refundable > 0 &&
                        hasCap("payments:refund") && (
                          <button
                            type="button"
                            onClick={() => void issueRefund(p)}
                            className="min-h-[34px] rounded bg-[#FEE2E2] px-2.5 font-semibold text-[#991B1B]"
                          >
                            Refund {formatMoney(refundable, settings.currency)}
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
