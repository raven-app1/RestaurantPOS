"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { useAppContext } from "@/components/Shell.tsx";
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

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F172A]">Menu Management</h1>
          <p className="text-xs text-[#64748B]">
            URL-only WebP/AVIF/SVG thumbnails (&lt;=400px); no base64 images stored in Atlas
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-[#FFFFFF]"
        >
          <Plus className="h-4 w-4" />
          New Item
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-[#FEE2E2] px-3 py-2 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="grid gap-3 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 sm:grid-cols-2 lg:grid-cols-5"
        >
          <input
            required
            placeholder="Item name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-[44px] rounded-lg border border-[#E5E7EB] px-3 text-sm"
          />
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="min-h-[44px] rounded-lg border border-[#E5E7EB] px-3 text-sm"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            step="0.01"
            min="0"
            required
            placeholder="Price"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="min-h-[44px] rounded-lg border border-[#E5E7EB] px-3 text-sm"
          />
          <input
            type="number"
            min="1"
            max="240"
            required
            placeholder="Prep min"
            value={prepMinutes}
            onChange={(e) => setPrepMinutes(e.target.value)}
            className="min-h-[44px] rounded-lg border border-[#E5E7EB] px-3 text-sm"
          />
          <input
            type="text"
            placeholder="Image URL (optional)"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            className="min-h-[44px] rounded-lg border border-[#E5E7EB] px-3 text-sm lg:col-span-4"
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-lg bg-[#22C55E] px-4 text-sm font-semibold text-[#FFFFFF]"
          >
            Save Item
          </button>
        </form>
      )}

      <div className="overflow-x-auto rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-sm">
        <table className="w-full min-w-[540px] text-left text-sm">
          <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-xs font-semibold uppercase text-[#64748B]">
            <tr>
              <th className="px-4 py-3">Item</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Price</th>
              <th className="px-4 py-3">Prep</th>
              <th className="px-4 py-3 text-right">Availability</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E7EB]">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#64748B]">
                  Loading menu...
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-semibold text-[#0F172A]">{item.name}</td>
                  <td className="px-4 py-3 text-[#64748B]">{catName(item.categoryId)}</td>
                  <td className="px-4 py-3">{formatMoney(item.priceCents, settings.currency)}</td>
                  <td className="px-4 py-3 text-[#64748B]">{item.prepMinutes}m</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void toggleAvailable(item)}
                      className={`min-h-[36px] rounded-full px-3 text-xs font-semibold ${
                        item.isAvailable
                          ? "bg-[#DCFCE7] text-[#166534]"
                          : "bg-[#FEE2E2] text-[#991B1B]"
                      }`}
                    >
                      {item.isAvailable ? "Available" : "86'd"}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
