"use client";

import { useEffect, useRef, useState } from "react";
import {
  Armchair,
  Banknote,
  CreditCard,
  HandCoins,
  Landmark,
  Printer,
  QrCode,
  Wallet,
  X,
} from "lucide-react";
import type { PaymentMethod } from "@/lib/db.ts";
import { formatMoney } from "@/lib/money.ts";
import { createClientId } from "@/lib/offline-queue.ts";

// ponytail: manual Card/UPI/Wallet confirmation and order-level split tender in v1; card terminal bridge and item-level split deferred.

export interface PayableOrder {
  id: string;
  orderNumber: number;
  tableCode?: string;
  totalCents: number;
  paidCents: number;
  paymentStatus: string;
}

export interface RecordedPayment {
  id: string;
  method: PaymentMethod;
  amountCents: number;
  tenderedCents: number;
  changeCents: number;
  refundedCents: number;
  type: "charge" | "refund";
}

const METHODS: Array<{
  id: PaymentMethod;
  label: string;
  emoji: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "cash", label: "Cash", emoji: "💵", icon: Banknote },
  { id: "card", label: "Card", emoji: "💳", icon: CreditCard },
  { id: "upi", label: "UPI", emoji: "📱", icon: QrCode },
  { id: "wallet", label: "Wallet", emoji: "👛", icon: Wallet },
];

const METHOD_ICONS: Record<PaymentMethod, React.ComponentType<{ className?: string }>> = {
  cash: Banknote,
  card: CreditCard,
  upi: QrCode,
  wallet: Wallet,
};

const QUICK_CHIPS = [2000, 5000, 10000];

interface PaymentModalProps {
  open: boolean;
  order: PayableOrder | null;
  currency: string;
  isOffline: boolean;
  existingPayments?: RecordedPayment[];
  onClose: () => void;
  onPaid: (updated: {
    orderId: string;
    paidCents: number;
    paymentStatus: string;
    changeCents: number;
    closed: boolean;
  }) => void;
  onPrint?: () => void;
}

export function PaymentModal(props: PaymentModalProps) {
  if (!props.open || !props.order) return null;
  const key = `${props.order.id}-${props.order.paidCents}-${props.order.paymentStatus}`;
  return (
    <PaymentModalContent
      key={key}
      order={props.order}
      currency={props.currency}
      isOffline={props.isOffline}
      existingPayments={props.existingPayments ?? []}
      onClose={props.onClose}
      onPaid={props.onPaid}
      onPrint={props.onPrint}
    />
  );
}

function PaymentModalContent({
  order,
  currency,
  isOffline,
  existingPayments,
  onClose,
  onPaid,
  onPrint,
}: {
  order: PayableOrder;
  currency: string;
  isOffline: boolean;
  existingPayments: RecordedPayment[];
  onClose: () => void;
  onPaid: PaymentModalProps["onPaid"];
  onPrint?: () => void;
}) {
  const remainingCents = Math.max(0, order.totalCents - order.paidCents);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [amountInput, setAmountInput] = useState(() =>
    (remainingCents / 100).toFixed(2)
  );
  const [refInput, setRefInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastChange, setLastChange] = useState<number | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const parsedFloat = Number(amountInput);
  const enteredCents =
    Number.isFinite(parsedFloat) && parsedFloat > 0
      ? Math.round(parsedFloat * 100)
      : 0;
  const isOverTender = enteredCents > remainingCents;
  const previewChange =
    method === "cash" && isOverTender ? enteredCents - remainingCents : 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (isOffline) {
      setError("Live payment capture requires an online connection.");
      return;
    }
    if (enteredCents <= 0) {
      setError("Enter an amount greater than 0.");
      return;
    }
    if (method !== "cash" && isOverTender) {
      setError("Non-cash over-tender is not allowed.");
      return;
    }

    setBusy(true);
    try {
      const clientPaymentId = createClientId("pay");
      const res = await fetch(`/api/orders/${order.id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientPaymentId,
          method,
          amountCents: method === "cash" ? Math.min(enteredCents, remainingCents) : enteredCents,
          tenderedCents: enteredCents,
          ...(refInput.trim() ? { ref: refInput.trim() } : {}),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        payment?: { changeCents: number };
        order?: { paidCents: number; paymentStatus: string };
      };
      if (!res.ok) {
        setError(data.error ?? "Payment failed");
        return;
      }
      const nextPaid = data.order?.paidCents ?? order.paidCents + enteredCents;
      const nextStatus = data.order?.paymentStatus ?? "paid";
      const change = data.payment?.changeCents ?? 0;
      const closed = nextStatus === "paid";
      setLastChange(change);
      onPaid({
        orderId: order.id,
        paidCents: nextPaid,
        paymentStatus: nextStatus,
        changeCents: change,
        closed,
      });
      if (!closed) {
        const nextRemaining = Math.max(0, order.totalCents - nextPaid);
        setAmountInput((nextRemaining / 100).toFixed(2));
        setRefInput("");
      }
    } catch {
      setError("Network error capturing payment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#26221F]/60 p-4"
    >
      <div className="sticker-card pop-in w-full max-w-md p-5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="sticker-badge flex h-12 w-12 -rotate-3 items-center justify-center bg-[#FFC531] text-2xl" aria-hidden="true">
              💰
            </span>
            <div>
              <h2 id="payment-modal-title" className="flex items-center gap-2 text-lg font-black text-[#26221F]">
                <HandCoins className="h-5 w-5 text-[#E8501E]" aria-hidden="true" />
                Pay up
              </h2>
              <p className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-[#77675A]">
                <span className="sticker-badge bg-[#26221F] px-1.5 py-0.5 text-[#FFC531]">#{order.orderNumber}</span>
                {order.tableCode && (
                  <span className="flex items-center gap-0.5">
                    <Armchair className="h-3.5 w-3.5" aria-hidden="true" /> {order.tableCode}
                  </span>
                )}
                <span>· {formatMoney(order.totalCents, currency)}</span>
              </p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close payment modal"
            onClick={onClose}
            className="sticker-btn flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full bg-[#FFFFFF] text-[#26221F]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Remaining Balance */}
        <div className="sticker-badge mt-4 flex items-center justify-between bg-[#FFF6E9] px-4 py-3">
          <span className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-[#77675A]">
            <Landmark className="h-4 w-4" aria-hidden="true" /> Due
          </span>
          <span className="text-2xl font-black text-[#26221F]">
            {formatMoney(remainingCents, currency)}
          </span>
          {order.paidCents > 0 && (
            <span className="text-xs font-bold text-[#166534]">
              ✓ {formatMoney(order.paidCents, currency)}
            </span>
          )}
        </div>

        {lastChange !== null && order.paymentStatus === "paid" ? (
          <div className="mt-4 space-y-3 text-center">
            <div className="sticker-card rotate-1 bg-[#DCFCE7] p-4 text-[#166534]">
              <div className="text-4xl" aria-hidden="true">🎉</div>
              <div className="mt-1 text-base font-black">Paid! Thank you 🙏</div>
              {lastChange > 0 && (
                <div className="sticker-badge mt-2 inline-block bg-[#FFFFFF] px-3 py-1 text-sm font-black text-[#26221F]">
                  ↩️ {formatMoney(lastChange, currency)}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              {onPrint && (
                <button
                  type="button"
                  onClick={onPrint}
                  className="sticker-btn flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-[#FFFFFF] px-4 text-sm font-extrabold text-[#26221F]"
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  🖨️ Receipt
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="sticker-btn flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-[#FFC531] px-4 text-base font-black text-[#26221F]"
              >
                ✓ Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div className="grid grid-cols-4 gap-2" role="tablist" aria-label="Payment method">
              {METHODS.map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={method === m.id}
                    aria-label={m.label}
                    onClick={() => {
                      setMethod(m.id);
                      setError(null);
                    }}
                    className={`flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-2xl border-2 text-xs font-extrabold transition ${
                      method === m.id
                        ? "-rotate-2 border-[#26221F] bg-[#FFC531] text-[#26221F] shadow-[3px_3px_0_#26221F]"
                        : "sticker-btn bg-[#FFFFFF] text-[#26221F]"
                    }`}
                  >
                    <span className="text-xl" aria-hidden="true">{m.emoji}</span>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {m.label}
                  </button>
                );
              })}
            </div>

            <div>
              <label
                htmlFor="tender-amount"
                className="mb-1 block text-xs font-black text-[#77675A]"
              >
                {method === "cash" ? "💵 Tendered" : "💳 Charge"}
              </label>
              <input
                id="tender-amount"
                type="number"
                step="0.01"
                min="0.01"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="sticker-card min-h-[60px] w-full rounded-2xl px-4 text-center text-3xl font-black text-[#26221F]"
              />
            </div>

            <div className="grid grid-cols-4 gap-2">
              {QUICK_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setAmountInput((chip / 100).toFixed(2))}
                  className="sticker-btn min-h-[44px] rounded-full bg-[#FFFFFF] text-sm font-black text-[#26221F]"
                >
                  {formatMoney(chip, currency).replace(/\.00$/, "")}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setAmountInput((remainingCents / 100).toFixed(2))}
                className="sticker-btn min-h-[44px] rounded-full bg-[#E8501E] text-sm font-black text-[#FFFFFF]"
              >
                🎯 Exact
              </button>
            </div>

            {method !== "cash" && (
              <div>
                <label
                  htmlFor="payment-ref"
                  className="mb-1 block text-xs font-bold text-[#77675A]"
                >
                  🔖 Ref / last 4 (optional)
                </label>
                <input
                  id="payment-ref"
                  type="text"
                  value={refInput}
                  onChange={(e) => setRefInput(e.target.value)}
                  placeholder="Auth code…"
                  className="min-h-[44px] w-full rounded-full border-2 border-[#26221F] bg-[#FFFFFF] px-3 text-sm font-bold text-[#26221F]"
                />
              </div>
            )}

            {previewChange > 0 && (
              <div className="sticker-badge flex items-center gap-2 bg-[#DCFCE7] px-3 py-2 text-sm font-black text-[#166534]">
                ↩️ <span>{formatMoney(previewChange, currency)}</span>
              </div>
            )}

            {existingPayments.length > 0 && (
              <div className="rounded-2xl border-2 border-dashed border-[#26221F] p-2.5 text-xs">
                <div className="mb-1 font-black text-[#77675A]">🧾 Tenders</div>
                <div className="space-y-1">
                  {existingPayments.map((p) => {
                    const PIcon = METHOD_ICONS[p.method];
                    return (
                      <div key={p.id} className="flex items-center justify-between font-bold text-[#26221F]">
                        <span className="flex items-center gap-1.5 uppercase">
                          <PIcon className="h-3.5 w-3.5" aria-hidden="true" />
                          {p.type === "refund" ? "↩️ " : ""}
                          {p.method}
                        </span>
                        <span>
                          {p.type === "refund" ? "-" : ""}
                          {formatMoney(p.amountCents, currency)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {isOffline && (
              <div className="sticker-badge flex items-center gap-2 bg-[#FEE2E2] px-3 py-2 text-xs font-bold text-[#991B1B]">
                📴 Offline — payments paused
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="sticker-badge flex items-center gap-2 bg-[#FEE2E2] px-3 py-2 text-xs font-bold text-[#991B1B]"
              >
                ⚠️ {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || isOffline || remainingCents <= 0}
              className="sticker-btn flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-[#E8501E] px-4 text-base font-black text-[#FFFFFF] disabled:opacity-60"
            >
              {busy ? (
                "⏳…"
              ) : enteredCents > 0 && enteredCents < remainingCents ? (
                <>✂️ Split · {formatMoney(enteredCents, currency)}</>
              ) : (
                <>💰 Take payment</>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
