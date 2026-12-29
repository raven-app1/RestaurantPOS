"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Clock, ImageIcon, Plus, UtensilsCrossed, X } from "lucide-react";
import { useAppContext } from "@/components/Shell.tsx";
import { EmptyState, FoodSticker, PageHead, foodEmoji, tileTone } from "@/components/ui.tsx";
import { formatMoney } from "@/lib/money.ts";

interface CategoryView {
  id: string;
  name: string;
}

interface MenuItemRow {
  id: string;
  categoryId: string;
  sku?: string;
  name: string;
  priceCents: number;
  prepMinutes: number;
  imageUrl?: string;
  isAvailable: boolean;
}

export default function MenuPage() {
  const { settings, menuRev, triggerSync } = useAppContext();
  const [categories, setCategories] = useState<CategoryView[]>([]);
  const [items, setItems] = useState<MenuItemRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [price, setPrice] = useState("10.00");
  const [prepMinutes, setPrepMinutes] = useState("10");
  const [imageUrl, setImageUrl] = useState("");

  const loadMenu = useCallback(async () => {
    try {
      const res = await fetch("/api/menu?includeRecipes=1", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        categories: CategoryView[];
        items: MenuItemRow[];
      };
      setCategories(data.categories);
      setItems(data.items);
      setCategoryId((prev) => prev || data.categories[0]?.id || "");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu, menuRev]);

  async function toggleAvailable(item: MenuItemRow) {
    setError(null);
    const res = await fetch(`/api/menu/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isAvailable: !item.isAvailable }),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setError(data.error ?? "Could not update item");
      return;
    }
    await triggerSync();
    await loadMenu();
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const priceCents = Math.round(Number(price) * 100);
    const res = await fetch("/api/menu", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        categoryId,
        name: name.trim(),
        priceCents,
        prepMinutes: Number(prepMinutes),
        ...(imageUrl.trim() ? { imageUrl: imageUrl.trim() } : {}),
        modifiers: [],
        recipe: [],
        isAvailable: true,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Could not create menu item");
      return;
    }
    setName("");
    setPrice("10.00");
    setPrepMinutes("10");
    setImageUrl("");
    setShowCreate(false);
    await triggerSync();
    await loadMenu();
  }

  const catName = (id: string) =>
    categories.find((c) => c.id === id)?.name ?? "Uncategorized";

  const inputCls =
    "min-h-[52px] w-full rounded-2xl border border-border-subtle bg-surface px-4 text-sm font-bold text-ink transition focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/20";

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <PageHead icon={UtensilsCrossed} emoji="" title="Menu" hint="Tap ON or 86'd to toggle a dish">
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          aria-pressed={showCreate}
          className="sticker-btn flex min-h-[48px] items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-black text-white"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
          Dish
        </button>
      </PageHead>

      {error && (
        <div role="alert" className="sticker-card flex items-center gap-2 bg-[#FEE2E2] px-3 py-2 text-sm font-bold text-[#991B1B]">
           {error}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="sticker-card pop-in grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5"
        >
          <input
            required
            aria-label="Item name"
            placeholder=" Name…"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputCls}
          />
          <select
            aria-label="Category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className={inputCls}
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {foodEmoji(c.name)} {c.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            step="0.01"
            min="0"
            required
            aria-label="Price"
            placeholder=" Price"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className={inputCls}
          />
          <input
            type="number"
            min="1"
            max="240"
            required
            aria-label="Prep minutes"
            placeholder=" Prep min"
            value={prepMinutes}
            onChange={(e) => setPrepMinutes(e.target.value)}
            className={inputCls}
          />
          <div className="relative lg:col-span-4">
            <ImageIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              type="text"
              aria-label="Image URL (optional)"
              placeholder=" Image URL (optional)"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              className={`${inputCls} pl-10`}
            />
          </div>
          <button
            type="submit"
            className="sticker-btn flex min-h-[48px] items-center justify-center gap-1.5 rounded-full bg-gold px-4 text-sm font-black text-coal"
          >
            <Check className="h-5 w-5" aria-hidden="true" />
            Save dish
          </button>
        </form>
      )}

      {loading ? (
        <div className="sticker-card">
          <EmptyState emoji="" title="Loading menu…" />
        </div>
      ) : items.length === 0 ? (
        <div className="sticker-card">
          <EmptyState emoji="" title="No dishes yet" hint="Tap  Dish to add the first one" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <div
              key={item.id}
              className={`sticker-card pop-in flex items-center gap-3 p-3 ${item.isAvailable ? "" : "opacity-70 saturate-0"}`}
            >
              <span
                className="sticker-badge flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden text-3xl"
                style={{ backgroundColor: tileTone(item.name) }}
                aria-hidden="true"
              >
                {item.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.imageUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <FoodSticker name={item.name} className="text-3xl" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-extrabold text-ink">{item.name}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span className="sticker-badge bg-neutral-btn px-2 py-0.5 text-[11px] font-extrabold text-ink">
                    {foodEmoji(catName(item.categoryId))} {catName(item.categoryId)}
                  </span>
                  <span className="sticker-badge flex items-center gap-0.5 bg-surface px-2 py-0.5 text-[11px] font-extrabold text-ink">
                    <Clock className="h-3 w-3" aria-hidden="true" /> {item.prepMinutes}m
                  </span>
                  <span className="rounded-full bg-primary px-2.5 py-0.5 text-sm font-extrabold text-white">
                    {formatMoney(item.priceCents, settings.currency)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void toggleAvailable(item)}
                aria-pressed={item.isAvailable}
                aria-label={`${item.name}: ${item.isAvailable ? "available, tap to 86" : "86'd, tap to make available"}`}
                title={item.isAvailable ? "Available" : "86'd"}
                className={`sticker-btn flex min-h-[48px] min-w-[52px] flex-col items-center justify-center gap-0.5 rounded-2xl px-2 text-white ${
                  item.isAvailable ? "bg-[#3F7A52]" : "bg-[#EF4444]"
                }`}
              >
                {item.isAvailable ? (
                  <Check className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <X className="h-5 w-5" aria-hidden="true" />
                )}
                <span className="text-[9px] font-black">{item.isAvailable ? "ON" : "86'd"}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
