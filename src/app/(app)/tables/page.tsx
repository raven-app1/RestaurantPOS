"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, RefreshCw } from "lucide-react";
import { FloorPlan, type FloorTableView } from "@/components/FloorPlan.tsx";
import { useAppContext } from "@/components/Shell.tsx";
import { formatMoney } from "@/lib/money.ts";

interface FloorView {
  id: string;
  name: string;
}

export default function TablesPage() {
  const { settings, ordersRev, hasCap } = useAppContext();
  const [floors, setFloors] = useState<FloorView[]>([]);
  const [tables, setTables] = useState<FloorTableView[]>([]);
  const [selectedFloorId, setSelectedFloorId] = useState<string>("");
  const [selectedTable, setSelectedTable] = useState<FloorTableView | null>(null);
  const [loading, setLoading] = useState(true);

  const [newCode, setNewCode] = useState("");
  const [newSeats, setNewSeats] = useState("4");
  const [showAdd, setShowAdd] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTables = useCallback(async () => {
    try {
      const res = await fetch("/api/tables", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        floors: FloorView[];
        tables: FloorTableView[];
      };
      setFloors(data.floors);
      setTables(data.tables);
      setSelectedFloorId((prev) => prev || data.floors[0]?.id || "");
      setSelectedTable((prev) =>
        prev ? data.tables.find((t) => t.id === prev.id) ?? null : null
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTables();
  }, [loadTables, ordersRev]);

  async function handleAddTable(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!selectedFloorId) return;
    const res = await fetch("/api/tables", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        floorId: selectedFloorId,
        code: newCode.trim().toUpperCase(),
        seats: Number(newSeats),
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Could not create table");
      return;
    }
    setNewCode("");
    setNewSeats("4");
    setShowAdd(false);
    await loadTables();
  }

  const visibleTables = tables.filter(
    (t) => !selectedFloorId || t.floorId === selectedFloorId
  );

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F172A]">Restaurant Floor Plan</h1>
          <p className="text-xs text-[#64748B]">
            Live table status derived from open orders
          </p>
        </div>

        <div className="flex items-center gap-2">
          {floors.length > 0 && (
            <select
              aria-label="Select floor"
              value={selectedFloorId}
              onChange={(e) => setSelectedFloorId(e.target.value)}
              className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-sm font-medium"
            >
              {floors.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            aria-label="Refresh floor plan"
            onClick={() => void loadTables()}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#FFFFFF]"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          {hasCap("settings:write") && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 text-sm font-semibold text-[#FFFFFF]"
            >
              <Plus className="h-4 w-4" />
              Add Table
            </button>
          )}
        </div>
      </div>

      {showAdd && (
        <form
          onSubmit={handleAddTable}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-4"
        >
          <div>
            <label htmlFor="table-code" className="mb-1 block text-xs text-[#64748B]">
              Code (e.g., T9)
            </label>
            <input
              id="table-code"
              required
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              className="min-h-[44px] w-32 rounded-lg border border-[#E5E7EB] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="table-seats" className="mb-1 block text-xs text-[#64748B]">
              Seats
            </label>
            <input
              id="table-seats"
              type="number"
              min="1"
              max="30"
              required
              value={newSeats}
              onChange={(e) => setNewSeats(e.target.value)}
              className="min-h-[44px] w-24 rounded-lg border border-[#E5E7EB] px-3 text-sm"
            />
          </div>
          <button
            type="submit"
            className="min-h-[44px] rounded-lg bg-[#22C55E] px-4 text-sm font-semibold text-[#FFFFFF]"
          >
            Save
          </button>
          {error && <p className="text-xs text-[#991B1B]">{error}</p>}
        </form>
      )}

      <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-sm">
        {loading ? (
          <div className="py-10 text-center text-sm text-[#64748B]">
            Loading tables...
          </div>
        ) : (
          <FloorPlan
            tables={visibleTables}
            selectedTableId={selectedTable?.id}
            onSelectTable={(t) => setSelectedTable(t)}
          />
        )}
      </div>

      {selectedTable && (
        <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">
                Table {selectedTable.code} ({selectedTable.seats} pax)
              </h2>
              <p className="text-xs capitalize text-[#64748B]">
                Status: {selectedTable.status}
              </p>
            </div>
            {hasCap("orders:create") && (
              <Link
                href={`/pos?tableId=${selectedTable.id}`}
                className="inline-flex min-h-[44px] items-center rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-[#FFFFFF]"
              >
                New Order on {selectedTable.code}
              </Link>
            )}
          </div>

          {selectedTable.activeOrders.length > 0 && (
            <ul className="mt-4 divide-y divide-[#E5E7EB] border-t border-[#E5E7EB]">
              {selectedTable.activeOrders.map((ord) => (
                <li
                  key={ord.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                >
                  <div>
                    <span className="font-bold text-[#0F172A]">
                      #{ord.orderNumber}
                    </span>{" "}
                    <span className="text-xs capitalize text-[#64748B]">
                      {ord.kitchenStatus} • {ord.paymentStatus.replace("_", " ")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#0F172A]">
                      {formatMoney(ord.totalCents, settings.currency)}
                    </span>
                    <Link
                      href={`/pos?orderId=${ord.id}`}
                      className="inline-flex min-h-[38px] items-center rounded-lg bg-[#F3F4F6] px-3 text-xs font-semibold text-[#0F172A]"
                    >
                      Add Items
                    </Link>
                    {ord.paymentStatus !== "paid" && hasCap("payments:capture") && (
                      <Link
                        href={`/pos?orderId=${ord.id}&pay=1`}
                        className="inline-flex min-h-[38px] items-center rounded-lg bg-[#22C55E] px-3 text-xs font-semibold text-[#FFFFFF]"
                      >
                        Pay
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
