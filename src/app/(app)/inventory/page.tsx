"use client";

import { useCallback, useEffect, useState } from "react";
import { useAppContext } from "@/components/Shell.tsx";

interface InventoryRow {
  id: string;
  sku?: string;
  name: string;
  unit: "g" | "ml" | "pcs";
  qty: number;
  lowStockThreshold: number;
  isLowStock: boolean;
}

interface MovementRow {
  id: string;
  inventoryItemId: string;
  delta: number;
  reason: string;
  createdAt: string;
}

export default function InventoryPage() {
  const { inventoryRev, triggerSync } = useAppContext();
  const [items, setItems] = useState<InventoryRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [adjustItemId, setAdjustItemId] = useState("");
  const [adjustDelta, setAdjustDelta] = useState("100");
  const [adjustReason, setAdjustReason] = useState<"restock" | "waste" | "adjust">("restock");

  const loadInventory = useCallback(async () => {
    try {
      const res = await fetch("/api/inventory?includeMovements=1", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        items: InventoryRow[];
        movements?: MovementRow[];
      };
      setItems(data.items);
      setMovements(data.movements ?? []);
      setAdjustItemId((prev) => prev || data.items[0]?.id || "");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory, inventoryRev]);

  async function handleAdjust(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const rawDelta = Number(adjustDelta);
    const delta =
      adjustReason === "waste" ? -Math.abs(rawDelta) : rawDelta;
    const res = await fetch("/api/inventory/adjust", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        inventoryItemId: adjustItemId,
        delta,
        reason: adjustReason,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Adjustment failed");
      return;
    }
    await triggerSync();
    await loadInventory();
  }

  const nameById = (id: string) =>
    items.find((i) => i.id === id)?.name ?? id.slice(-6);

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4">
      <div>
        <h1 className="text-xl font-bold text-[#0F172A]">Inventory</h1>
        <p className="text-xs text-[#64748B]">
          Integer base units (g, ml, pcs); deducted atomically at order placement/fire
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-[#FEE2E2] px-3 py-2 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      <form
        onSubmit={handleAdjust}
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm"
      >
        <div className="min-w-[180px] flex-1">
          <label htmlFor="inv-item" className="mb-1 block text-xs text-[#64748B]">
            Ingredient
          </label>
          <select
            id="inv-item"
            value={adjustItemId}
            onChange={(e) => setAdjustItemId(e.target.value)}
            className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] px-3 text-sm"
          >
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} ({item.qty} {item.unit})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="inv-reason" className="mb-1 block text-xs text-[#64748B]">
            Reason
          </label>
          <select
            id="inv-reason"
            value={adjustReason}
            onChange={(e) =>
              setAdjustReason(e.target.value as "restock" | "waste" | "adjust")
            }
            className="min-h-[44px] rounded-lg border border-[#E5E7EB] px-3 text-sm"
          >
            <option value="restock">Restock</option>
            <option value="waste">Waste</option>
            <option value="adjust">Manual Adjust</option>
          </select>
        </div>
        <div>
          <label htmlFor="inv-delta" className="mb-1 block text-xs text-[#64748B]">
            Qty Delta
          </label>
          <input
            id="inv-delta"
            type="number"
            required
            value={adjustDelta}
            onChange={(e) => setAdjustDelta(e.target.value)}
            className="min-h-[44px] w-28 rounded-lg border border-[#E5E7EB] px-3 text-sm"
          />
        </div>
        <button
          type="submit"
          className="min-h-[44px] rounded-lg bg-[#2563EB] px-5 text-sm font-semibold text-[#FFFFFF]"
        >
          Apply
        </button>
      </form>

      <div className="overflow-x-auto rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-sm">
        <table className="w-full min-w-[500px] text-left text-sm">
          <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-xs font-semibold uppercase text-[#64748B]">
            <tr>
              <th className="px-4 py-3">Ingredient</th>
              <th className="px-4 py-3">On Hand</th>
              <th className="px-4 py-3">Low Threshold</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E7EB]">
            {loading ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-[#64748B]">
                  Loading stock...
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-semibold text-[#0F172A]">{item.name}</td>
                  <td className="px-4 py-3">
                    {item.qty} {item.unit}
                  </td>
                  <td className="px-4 py-3 text-[#64748B]">
                    {item.lowStockThreshold} {item.unit}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        item.isLowStock
                          ? "bg-[#FEE2E2] text-[#991B1B]"
                          : "bg-[#DCFCE7] text-[#166534]"
                      }`}
                    >
                      {item.isLowStock ? "Low" : "OK"}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {movements.length > 0 && (
        <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm">
          <h2 className="mb-3 text-sm font-bold text-[#0F172A]">Recent Movements</h2>
          <ul className="divide-y divide-[#E5E7EB] text-xs">
            {movements.slice(0, 15).map((m) => (
              <li key={m.id} className="flex justify-between py-2">
                <span>
                  <strong className="text-[#0F172A]">{nameById(m.inventoryItemId)}</strong>{" "}
                  <span className="capitalize text-[#64748B]">({m.reason})</span>
                </span>
                <span
                  className={
                    m.delta < 0
                      ? "font-semibold text-[#991B1B]"
                      : m.delta > 0
                        ? "font-semibold text-[#166534]"
                        : "text-[#64748B]"
                  }
                >
                  {m.delta > 0 ? `+${m.delta}` : m.delta}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
