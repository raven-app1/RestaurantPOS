"use client";

import { useEffect, useRef, useState } from "react";
import { Printer, X } from "lucide-react";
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

const METHODS: Array<{ id: PaymentMethod; label: string }> = [
  { id: "cash", label: "Cash" },
  { id: "card", label: "Card" },
  { id: "upi", label: "UPI" },
  { id: "wallet", label: "Wallet" },
];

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id="payment-modal-title" className="text-lg font-bold text-[#0F172A]">
              Payment Options
            </h2>
            <p className="text-xs text-[#64748B]">
              Order #{order.orderNumber}
              {order.tableCode ? ` • Table ${order.tableCode}` : ""} • Total{" "}
              {formatMoney(order.totalCents, currency)}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close payment modal"
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F3F4F6]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Remaining Balance */}
        <div className="mt-4 rounded-xl bg-[#F8FAFC] p-3">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-[#64748B]">
              Remaining Balance
            </span>
            <span className="text-xl font-bold text-[#0F172A]">
              {formatMoney(remainingCents, currency)}
            </span>
          </div>
          {order.paidCents > 0 && (
            <div className="mt-1 text-xs text-[#166534]">
              Paid so far: {formatMoney(order.paidCents, currency)}
            </div>
          )}
        </div>

        {lastChange !== null && order.paymentStatus === "paid" ? (
          <div className="mt-4 space-y-3 text-center">
            <div className="rounded-xl bg-[#DCFCE7] p-4 text-[#166534]">
              <div className="text-base font-bold">Payment Complete</div>
              {lastChange > 0 && (
                <div className="mt-1 text-sm">
                  Change due: {formatMoney(lastChange, currency)}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              {onPrint && (
                <button
                  type="button"
                  onClick={onPrint}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#F3F4F6] px-4 text-sm font-semibold text-[#0F172A]"
                >
                  <Printer className="h-4 w-4" />
                  Print Receipt
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] flex-1 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-[#FFFFFF]"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div className="grid grid-cols-4 gap-2" role="tablist" aria-label="Payment method">
              {METHODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={method === m.id}
                  onClick={() => {
                    setMethod(m.id);
                    setError(null);
                  }}
                  className={`min-h-[44px] rounded-lg border text-sm font-semibold transition ${
                    method === m.id
                      ? "border-[#2563EB] bg-[#2563EB] text-[#FFFFFF]"
                      : "border-[#E5E7EB] bg-[#FFFFFF] text-[#0F172A] hover:bg-[#F3F4F6]"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div>
              <label
                htmlFor="tender-amount"
                className="mb-1 block text-xs font-medium text-[#64748B]"
              >
                {method === "cash" ? "Cash Tendered" : "Amount to Charge"}
              </label>
              <input
                id="tender-amount"
                type="number"
                step="0.01"
                min="0.01"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="min-h-[52px] w-full rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-xl font-bold text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
              />
            </div>

            <div className="grid grid-cols-4 gap-2">
              {QUICK_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setAmountInput((chip / 100).toFixed(2))}
                  className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-[#F3F4F6] text-sm font-semibold text-[#0F172A] hover:bg-[#E5E7EB]"
                >
                  {formatMoney(chip, currency).replace(/\.00$/, "")}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setAmountInput((remainingCents / 100).toFixed(2))}
                className="min-h-[44px] rounded-lg border border-[#2563EB]/30 bg-[#DBEAFE] text-sm font-semibold text-[#1D4ED8]"
              >
                Exact
              </button>
            </div>

            {method !== "cash" && (
              <div>
                <label
                  htmlFor="payment-ref"
                  className="mb-1 block text-xs font-medium text-[#64748B]"
                >
                  Reference / Last 4 Digits (Optional)
                </label>
                <input
                  id="payment-ref"
                  type="text"
                  value={refInput}
                  onChange={(e) => setRefInput(e.target.value)}
                  placeholder="Auth code or note"
                  className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-sm text-[#0F172A]"
                />
              </div>
            )}

            {previewChange > 0 && (
              <div className="rounded-lg bg-[#DCFCE7] px-3 py-2 text-sm font-medium text-[#166534]">
                Change due: {formatMoney(previewChange, currency)}
              </div>
            )}

            {existingPayments.length > 0 && (
              <div className="rounded-lg border border-[#E5E7EB] p-2.5 text-xs">
                <div className="mb-1 font-semibold text-[#64748B]">Recorded Tenders</div>
                <div className="space-y-1">
                  {existingPayments.map((p) => (
                    <div key={p.id} className="flex justify-between text-[#0F172A]">
                      <span className="uppercase">
                        {p.type === "refund" ? "Refund " : ""}
                        {p.method}
                      </span>
                      <span>
                        {p.type === "refund" ? "-" : ""}
                        {formatMoney(p.amountCents, currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {isOffline && (
              <div className="rounded-lg bg-[#FEE2E2] px-3 py-2 text-xs font-medium text-[#991B1B]">
                Offline: live payments are disabled until connection returns.
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-lg bg-[#FEE2E2] px-3 py-2 text-xs font-medium text-[#991B1B]"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || isOffline || remainingCents <= 0}
              className="min-h-[48px] w-full rounded-lg bg-[#2563EB] px-4 text-sm font-bold text-[#FFFFFF] transition hover:bg-[#1D4ED8] disabled:opacity-60"
            >
              {busy
                ? "Processing..."
                : enteredCents > 0 && enteredCents < remainingCents
                  ? `Capture Split (${formatMoney(enteredCents, currency)})`
                  : "Complete Payment"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
