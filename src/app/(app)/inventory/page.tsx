"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Package,
  PackagePlus,
  Scale,
  SlidersHorizontal,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useAppContext } from "@/components/Shell.tsx";
import { EmptyState, PageHead, tileTone } from "@/components/ui.tsx";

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

const REASONS: Array<{
  value: "restock" | "waste" | "adjust";
  label: string;
  emoji: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: "restock", label: "Restock", emoji: "", icon: PackagePlus },
  { value: "waste", label: "Waste", emoji: "", icon: Trash2 },
  { value: "adjust", label: "Adjust", emoji: "", icon: SlidersHorizontal },
];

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

  const lowCount = items.filter((i) => i.isLowStock).length;

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4">
      <PageHead
        icon={Package}
        emoji=""
        title="Stock"
        hint={lowCount > 0 ? `${lowCount} below threshold` : "Everything stocked"}
      >
        <span className="sticker-badge flex items-center gap-1.5 bg-surface px-3 py-2 text-sm font-black text-ink">
          <Package className="h-4 w-4 text-primary" aria-hidden="true" />
          {items.length} items
        </span>
      </PageHead>

      {error && (
        <div role="alert" className="sticker-card flex items-center gap-2 bg-[#FEE2E2] px-3 py-2 text-sm font-bold text-[#991B1B]">
           {error}
        </div>
      )}

      {lowCount > 0 && (
        <div role="alert" className="flex items-center gap-2.5 rounded-3xl border border-[#F3C6AE] bg-[#FDEEE4] px-4 py-3 text-sm font-bold text-[#9A3412]">
          <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{lowCount} {lowCount === 1 ? "ingredient is" : "ingredients are"} below threshold. Restock before the rush.</span>
        </div>
      )}

      <form
        onSubmit={handleAdjust}
        className="sticker-card flex flex-wrap items-end gap-3 p-4"
      >
        <div className="min-w-[180px] flex-1">
          <label htmlFor="inv-item" className="mb-1 flex items-center gap-1 text-xs font-black text-muted">
            <Package className="h-3.5 w-3.5" aria-hidden="true" /> Ingredient
          </label>
          <select
            id="inv-item"
            value={adjustItemId}
            onChange={(e) => setAdjustItemId(e.target.value)}
            className="min-h-[52px] w-full rounded-2xl border border-border-subtle bg-surface px-3 text-sm font-extrabold"
          >
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.qty} {item.unit}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className="mb-1 block text-xs font-black text-muted" id="inv-reason-label">
            Reason
          </span>
          <div className="sticker-card flex rounded-full p-1" role="radiogroup" aria-labelledby="inv-reason-label">
            {REASONS.map((r) => {
              const Icon = r.icon;
              const active = adjustReason === r.value;
              return (
                <button
                  key={r.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={r.label}
                  onClick={() => setAdjustReason(r.value)}
                  className={`flex min-h-[40px] items-center gap-1 rounded-full border-2 px-2.5 text-xs font-extrabold ${
                    active
                      ? "border-transparent bg-navy text-ivory shadow"
                      : "border-transparent text-muted"
                  }`}
                >
                  <span aria-hidden="true">{r.emoji}</span>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{r.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label htmlFor="inv-delta" className="mb-1 flex items-center gap-1 text-xs font-black text-muted">
            <Scale className="h-3.5 w-3.5" aria-hidden="true" /> Qty
          </label>
          <input
            id="inv-delta"
            type="number"
            required
            value={adjustDelta}
            onChange={(e) => setAdjustDelta(e.target.value)}
            className="min-h-[52px] w-28 rounded-2xl border border-border-subtle bg-surface px-3 text-center text-base font-black"
          />
        </div>
        <button
          type="submit"
          className="sticker-btn flex min-h-[48px] items-center gap-1.5 rounded-full bg-primary px-5 text-sm font-black text-white"
        >
          <Check className="h-5 w-5" aria-hidden="true" />
          Apply
        </button>
      </form>

      {loading ? (
        <div className="sticker-card">
          <EmptyState emoji="" title="Counting stock…" />
        </div>
      ) : items.length === 0 ? (
        <div className="sticker-card">
          <EmptyState emoji="" title="No stock yet" hint="Ingredients will appear here" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <div
              key={item.id}
              className={`sticker-card pop-in p-4 ${item.isLowStock ? "" : ""}`}
              style={item.isLowStock ? { borderColor: "#EF4444" } : undefined}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="sticker-badge flex h-11 w-11 shrink-0 items-center justify-center text-xl"
                    style={{ backgroundColor: tileTone(item.name) }}
                    aria-hidden="true"
                  >
                    <Scale className="h-5 w-5 text-coal" />
                  </span>
                  <span className="truncate text-sm font-extrabold text-ink">{item.name}</span>
                </span>
                {item.isLowStock ? (
                  <span className="sticker-badge flex items-center gap-1 bg-[#EF4444] px-2 py-1 text-[11px] font-black text-white">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> LOW 
                  </span>
                ) : (
                  <span className="sticker-badge flex items-center gap-1 bg-[#3F7A52] px-2 py-1 text-[11px] font-black text-white">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" /> OK
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-end justify-between">
                <span className="text-3xl font-black leading-none text-ink">
                  {item.qty}
                  <span className="ml-1 text-base font-extrabold text-muted">{item.unit}</span>
                </span>
                <span className="text-xs font-bold text-muted">
                   &lt; {item.lowStockThreshold} {item.unit}
                </span>
              </div>
              <div className="mt-2 h-3 w-full overflow-hidden rounded-full border border-border-subtle bg-neutral-btn" aria-hidden="true">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max(4, Math.min(100, item.lowStockThreshold > 0 ? (item.qty / (item.lowStockThreshold * 3)) * 100 : 100))}%`,
                    backgroundColor: item.isLowStock ? "#EF4444" : "#3F7A52",
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {movements.length > 0 && (
        <div className="sticker-card p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-black text-ink">
            <TrendingUp className="h-5 w-5 text-primary" aria-hidden="true" />
            Recent moves 
          </h2>
          <ul className="space-y-2 text-xs">
            {movements.slice(0, 15).map((m) => (
              <li
                key={m.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-canvas px-3 py-2"
              >
                <span className="flex items-center gap-2 font-bold text-ink">
                  <span
                    className={`sticker-badge flex h-7 w-7 items-center justify-center text-white ${
                      m.delta < 0 ? "bg-[#EF4444]" : "bg-[#3F7A52]"
                    }`}
                    aria-hidden="true"
                  >
                    {m.delta < 0 ? <TrendingDown className="h-4 w-4" /> : <TrendingUp className="h-4 w-4" />}
                  </span>
                  <span className="truncate">{nameById(m.inventoryItemId)}</span>
                  <span className="sticker-badge bg-surface px-1.5 py-0.5 text-[10px] font-black capitalize text-muted">
                    {m.reason}
                  </span>
                </span>
                <span className={`shrink-0 font-black ${m.delta < 0 ? "text-[#991B1B]" : "text-[#166534]"}`}>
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
