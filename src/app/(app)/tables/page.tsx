"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Armchair, Banknote, Plus, RefreshCw, Users } from "lucide-react";
import { FloorPlan, type FloorTableView } from "@/components/FloorPlan.tsx";
import { useAppContext } from "@/components/Shell.tsx";
import { KitchenPill, PageHead, PayPill } from "@/components/ui.tsx";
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
      <PageHead emoji="🪑" title="Floor plan" hint="Tap a table 👇">
        {floors.length > 0 && (
          <select
            aria-label="Select floor"
            value={selectedFloorId}
            onChange={(e) => setSelectedFloorId(e.target.value)}
            className="sticker-btn min-h-[48px] rounded-full bg-[#FFFFFF] px-3 text-sm font-extrabold"
          >
            {floors.map((f) => (
              <option key={f.id} value={f.id}>
                🏢 {f.name}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          aria-label="Refresh floor plan"
          title="Refresh"
          onClick={() => void loadTables()}
          className="sticker-btn flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full bg-[#FFFFFF] text-[#26221F]"
        >
          <RefreshCw className="h-5 w-5" />
        </button>
        {hasCap("settings:write") && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            aria-pressed={showAdd}
            className="sticker-btn flex min-h-[48px] items-center gap-1.5 rounded-full bg-[#E8501E] px-4 text-sm font-black text-[#FFFFFF]"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
            Table
          </button>
        )}
      </PageHead>

      {showAdd && (
        <form
          onSubmit={handleAddTable}
          className="sticker-card pop-in flex flex-wrap items-end gap-3 p-4"
        >
          <div>
            <label htmlFor="table-code" className="mb-1 flex items-center gap-1 text-xs font-black text-[#77675A]">
              <Armchair className="h-3.5 w-3.5" aria-hidden="true" /> Code
            </label>
            <input
              id="table-code"
              required
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="T9"
              className="min-h-[44px] w-32 rounded-full border-2 border-[#26221F] px-3 text-center text-base font-black uppercase"
            />
          </div>
          <div>
            <label htmlFor="table-seats" className="mb-1 flex items-center gap-1 text-xs font-black text-[#77675A]">
              <Users className="h-3.5 w-3.5" aria-hidden="true" /> Seats
            </label>
            <input
              id="table-seats"
              type="number"
              min="1"
              max="30"
              required
              value={newSeats}
              onChange={(e) => setNewSeats(e.target.value)}
              className="min-h-[44px] w-24 rounded-full border-2 border-[#26221F] px-3 text-center text-base font-black"
            />
          </div>
          <button
            type="submit"
            className="sticker-btn min-h-[48px] rounded-full bg-[#FFC531] px-5 text-sm font-black text-[#26221F]"
          >
            ✓ Save
          </button>
          {error && <p className="text-xs font-bold text-[#991B1B]">⚠️ {error}</p>}
        </form>
      )}

      <div className="sticker-card p-5">
        {loading ? (
          <div className="py-10 text-center">
            <span className="text-5xl" aria-hidden="true">🪑</span>
            <p className="mt-2 text-sm font-black text-[#77675A]">Setting tables…</p>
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
        <div className="sticker-card pop-in p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="sticker-badge flex h-12 w-12 -rotate-3 items-center justify-center bg-[#FFC531] text-xl font-black text-[#26221F]">
                {selectedTable.code}
              </span>
              <div>
                <h2 className="flex items-center gap-1.5 text-base font-black text-[#26221F]">
                  <Users className="h-4 w-4 text-[#77675A]" aria-hidden="true" />
                  {selectedTable.seats} seats
                </h2>
                <p className="text-xs font-bold capitalize text-[#77675A]">{selectedTable.status}</p>
              </div>
            </div>
            {hasCap("orders:create") && (
              <Link
                href={`/pos?tableId=${selectedTable.id}`}
                className="sticker-btn inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#E8501E] px-4 text-sm font-black text-[#FFFFFF]"
              >
                <Plus className="h-5 w-5" aria-hidden="true" />
                New order 🧾
              </Link>
            )}
          </div>

          {selectedTable.activeOrders.length > 0 && (
            <ul className="mt-4 space-y-2">
              {selectedTable.activeOrders.map((ord) => (
                <li
                  key={ord.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#26221F] bg-[#FFF6E9] px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="sticker-badge -rotate-2 bg-[#26221F] px-2 py-0.5 font-black text-[#FFC531]">
                      #{ord.orderNumber}
                    </span>
                    <KitchenPill status={ord.kitchenStatus as never} />
                    <PayPill status={ord.paymentStatus as never} />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="sticker-badge bg-[#FFC531] px-2 py-0.5 text-sm font-black text-[#26221F]">
                      {formatMoney(ord.totalCents, settings.currency)}
                    </span>
                    <Link
                      href={`/pos?orderId=${ord.id}`}
                      className="sticker-btn inline-flex min-h-[40px] items-center gap-1 rounded-full bg-[#FFFFFF] px-3 text-xs font-extrabold text-[#26221F]"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Items
                    </Link>
                    {ord.paymentStatus !== "paid" && hasCap("payments:capture") && (
                      <Link
                        href={`/pos?orderId=${ord.id}&pay=1`}
                        className="sticker-btn inline-flex min-h-[40px] items-center gap-1 rounded-full bg-[#149A4C] px-3 text-xs font-black text-[#FFFFFF]"
                      >
                        <Banknote className="h-3.5 w-3.5" aria-hidden="true" /> Pay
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
