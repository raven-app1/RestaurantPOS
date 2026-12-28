"use client";

import { TABLE_STATUS_STYLE, type TableDisplayStatus } from "@/lib/status.ts";

export interface FloorTableView {
  id: string;
  floorId: string;
  code: string;
  seats: number;
  status: TableDisplayStatus;
  activeOrders: Array<{
    id: string;
    orderNumber: number;
    kitchenStatus: string;
    paymentStatus: string;
    totalCents: number;
    paidCents: number;
  }>;
}

const LEGEND_ORDER: TableDisplayStatus[] = [
  "occupied",
  "available",
  "preparing",
  "ready",
];

export function FloorPlan({
  tables,
  selectedTableId,
  onSelectTable,
  compact = false,
}: {
  tables: FloorTableView[];
  selectedTableId?: string;
  onSelectTable?: (table: FloorTableView) => void;
  compact?: boolean;
}) {
  return (
    <div className="space-y-4">
      <div
        className={`grid gap-3 ${
          compact ? "grid-cols-3 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"
        }`}
      >
        {tables.map((table) => {
          const style = TABLE_STATUS_STYLE[table.status];
          const isSelected = selectedTableId === table.id;
          return (
            <button
              key={table.id}
              type="button"
              onClick={() => onSelectTable?.(table)}
              aria-pressed={isSelected}
              className={`flex min-h-[76px] flex-col items-center justify-center rounded-xl border-2 px-3 py-3 text-center transition ${
                isSelected ? "ring-2 ring-[#2563EB]/40" : ""
              }`}
              style={{
                borderColor: isSelected ? "#2563EB" : style.borderHex,
                backgroundColor: isSelected ? "#2563EB" : style.bgHex,
                color: isSelected ? "#FFFFFF" : style.textHex,
              }}
            >
              <span className="text-base font-bold">{table.code}</span>
              <span
                className={`text-xs ${isSelected ? "text-[#DBEAFE]" : "text-[#64748B]"}`}
              >
                {table.seats} pax
              </span>
              {table.activeOrders.length > 0 && (
                <span
                  className={`mt-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    isSelected
                      ? "bg-[#FFFFFF]/20 text-[#FFFFFF]"
                      : "bg-[#FFFFFF]/80 text-[#0F172A]"
                  }`}
                >
                  {table.activeOrders.length === 1
                    ? `#${table.activeOrders[0]!.orderNumber}`
                    : `${table.activeOrders.length} orders`}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs text-[#64748B]">
        {LEGEND_ORDER.map((statusKey) => {
          const meta = TABLE_STATUS_STYLE[statusKey];
          return (
            <div key={statusKey} className="flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: meta.dotHex }}
              />
              <span>{meta.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
