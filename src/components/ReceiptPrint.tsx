import { formatMoney } from "@/lib/money.ts";

// ponytail: browser/OS @media print (58mm/80mm) in v1; LAN ESC/POS printer bridge requires separate local app.

export interface ReceiptData {
  businessName: string;
  footer: string;
  currency: string;
  orderNumber: number;
  type: string;
  tableCode?: string;
  createdAt: string;
  items: Array<{
    name: string;
    qty: number;
    unitPriceCents: number;
    modifiers?: Array<{ name: string; priceDeltaCents: number }>;
    note?: string;
  }>;
  subtotalCents: number;
  discountCents: number;
  serviceChargeCents: number;
  taxCents: number;
  taxBpsSnapshot: number;
  totalCents: number;
  payments?: Array<{
    method: string;
    amountCents: number;
    tenderedCents: number;
    changeCents: number;
    type: "charge" | "refund";
  }>;
}

export function ReceiptPrint({
  receipt,
  width = "80mm",
}: {
  receipt: ReceiptData | null;
  width?: "58mm" | "80mm";
}) {
  if (!receipt) return null;

  return (
    <div
      className={`receipt-print-only ${width === "58mm" ? "receipt-58mm" : "receipt-80mm"}`}
    >
      <div className="text-center">
        <div className="text-sm font-bold">{receipt.businessName}</div>
        <div>Order #{receipt.orderNumber}</div>
        <div>
          {receipt.type.replace("_", " ").toUpperCase()}
          {receipt.tableCode ? ` • Table ${receipt.tableCode}` : ""}
        </div>
        <div>{new Date(receipt.createdAt).toLocaleString()}</div>
      </div>

      <hr className="my-2 border-dashed border-[#000000]" />

      <div className="space-y-1">
        {receipt.items.map((item, idx) => {
          const modTotal = (item.modifiers ?? []).reduce(
            (sum, m) => sum + m.priceDeltaCents,
            0
          );
          const lineTotal = (item.unitPriceCents + modTotal) * item.qty;
          return (
            <div key={`${item.name}-${idx}`}>
              <div className="flex justify-between gap-2">
                <span>
                  {item.qty}x {item.name}
                </span>
                <span>{formatMoney(lineTotal, receipt.currency)}</span>
              </div>
              {item.modifiers && item.modifiers.length > 0 && (
                <div className="pl-3 text-[10px]">
                  {item.modifiers.map((m) => m.name).join(", ")}
                </div>
              )}
              {item.note && <div className="pl-3 text-[10px]">Note: {item.note}</div>}
            </div>
          );
        })}
      </div>

      <hr className="my-2 border-dashed border-[#000000]" />

      <div className="space-y-0.5">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{formatMoney(receipt.subtotalCents, receipt.currency)}</span>
        </div>
        {receipt.discountCents > 0 && (
          <div className="flex justify-between">
            <span>Discount</span>
            <span>-{formatMoney(receipt.discountCents, receipt.currency)}</span>
          </div>
        )}
        {receipt.serviceChargeCents > 0 && (
          <div className="flex justify-between">
            <span>Service</span>
            <span>{formatMoney(receipt.serviceChargeCents, receipt.currency)}</span>
          </div>
        )}
        <div className="flex justify-between">
          <span>Tax ({(receipt.taxBpsSnapshot / 100).toFixed(2).replace(/\.00$/, "")}%)</span>
          <span>{formatMoney(receipt.taxCents, receipt.currency)}</span>
        </div>
        <div className="flex justify-between pt-1 text-sm font-bold">
          <span>Total</span>
          <span>{formatMoney(receipt.totalCents, receipt.currency)}</span>
        </div>
      </div>

      {receipt.payments && receipt.payments.length > 0 && (
        <>
          <hr className="my-2 border-dashed border-[#000000]" />
          <div className="space-y-0.5">
            {receipt.payments.map((p, idx) => (
              <div key={idx}>
                <div className="flex justify-between">
                  <span>
                    {p.type === "refund" ? "Refund " : ""}
                    {p.method.toUpperCase()}
                  </span>
                  <span>
                    {p.type === "refund" ? "-" : ""}
                    {formatMoney(p.amountCents, receipt.currency)}
                  </span>
                </div>
                {p.changeCents > 0 && (
                  <div className="flex justify-between text-[10px]">
                    <span>Change</span>
                    <span>{formatMoney(p.changeCents, receipt.currency)}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      <hr className="my-2 border-dashed border-[#000000]" />
      <div className="text-center text-[10px]">{receipt.footer}</div>
      <div className="text-center text-[9px]">Powered by Ember POS</div>
    </div>
  );
}
