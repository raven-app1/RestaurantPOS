"use client";

import { AlarmClock, BellRing, ChefHat, CheckCheck, Users } from "lucide-react";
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

const STATUS_ICON: Record<TableDisplayStatus, React.ComponentType<{ className?: string }>> = {
  occupied: Users,
  available: CheckCheck,
  preparing: ChefHat,
  ready: BellRing,
};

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
          const Icon = STATUS_ICON[table.status];
          return (
            <button
              key={table.id}
              type="button"
              onClick={() => onSelectTable?.(table)}
              aria-pressed={isSelected}
              aria-label={`Table ${table.code}, ${style.label}, ${table.seats} seats${table.activeOrders.length ? `, ${table.activeOrders.length} active orders` : ""}`}
              className={`sticker-tile relative flex min-h-[96px] flex-col items-center justify-center rounded-3xl px-3 py-3 text-center ${
                isSelected ? "-rotate-1 ring-4 ring-[#FFC531]" : ""
              }`}
              style={{
                backgroundColor: isSelected ? "#FFC531" : style.bgHex,
                color: isSelected ? "#26221F" : style.textHex,
              }}
            >
              <span
                className="sticker-badge absolute -right-1.5 -top-1.5 flex h-8 w-8 rotate-6 items-center justify-center bg-[#FFFFFF]"
                aria-hidden="true"
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="text-2xl font-black leading-none">{table.code}</span>
              <span className="mt-1.5 flex items-center gap-1 text-xs font-bold opacity-80">
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                {table.seats}
              </span>
              {table.activeOrders.length > 0 && (
                <span className="sticker-badge mt-2 inline-flex items-center gap-1 bg-[#26221F] px-2 py-0.5 text-[11px] font-extrabold text-[#FFC531]">
                  <AlarmClock className="h-3 w-3" aria-hidden="true" />
                  {table.activeOrders.length === 1
                    ? `#${table.activeOrders[0]!.orderNumber}`
                    : table.activeOrders.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#77675A]">
        {LEGEND_ORDER.map((statusKey) => {
          const meta = TABLE_STATUS_STYLE[statusKey];
          const Icon = STATUS_ICON[statusKey];
          return (
            <span
              key={statusKey}
              className="sticker-badge inline-flex items-center gap-1.5 bg-[#FFFFFF] px-2.5 py-1 text-[#26221F]"
            >
              <span
                className="inline-block h-2.5 w-2.5 rounded-full border border-[#26221F]"
                style={{ backgroundColor: meta.dotHex }}
              />
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {meta.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}
