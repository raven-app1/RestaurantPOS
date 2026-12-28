"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Armchair,
  BadgePercent,
  Banknote,
  Bike,
  CheckCircle2,
  Clock,
  MapPin,
  Minus,
  PauseCircle,
  Phone,
  Plus,
  Printer,
  Search,
  Send,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  User,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { useAppContext } from "@/components/Shell.tsx";
import { PaymentModal, type PayableOrder, type RecordedPayment } from "@/components/PaymentModal.tsx";
import { ReceiptPrint, type ReceiptData } from "@/components/ReceiptPrint.tsx";
import { computeOrderTotals, formatMoney } from "@/lib/money.ts";
import {
  clearDraft,
  enqueueOutbox,
  loadDraft,
  loadMenuSnapshot,
  saveDraft,
  saveMenuSnapshot,
} from "@/lib/offline-queue.ts";
import { ONLINE_STATUS_STYLE, type OrderType } from "@/lib/status.ts";
import { EmptyState, FoodSticker, foodEmoji, tileTone } from "@/components/ui.tsx";

const ORDER_TYPE_TABS: Array<{
  id: OrderType;
  label: string;
  emoji: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "dine_in", label: "Dine In", emoji: "🍽️", icon: UtensilsCrossed },
  { id: "takeaway", label: "Takeaway", emoji: "🛍️", icon: ShoppingBag },
  { id: "delivery", label: "Delivery", emoji: "🛵", icon: Bike },
];

interface CategoryItem {
  id: string;
  name: string;
  sortOrder: number;
}

interface ModifierOption {
  id: string;
  name: string;
  priceDeltaCents: number;
  required?: boolean;
}

interface MenuItemView {
  id: string;
  categoryId: string;
  name: string;
  priceCents: number;
  prepMinutes: number;
  imageUrl?: string;
  modifiers: ModifierOption[];
  isAvailable: boolean;
}

interface TableOption {
  id: string;
  code: string;
  seats: number;
  status: string;
}

interface CartLine {
  key: string;
  menuItemId: string;
  name: string;
  unitPriceCents: number;
  qty: number;
  modifiers: ModifierOption[];
  note: string;
}

interface PlacedConfirmation {
  orderId?: string;
  orderNumber?: number;
  tableCode?: string;
  totalCents: number;
  etaMinutes: number;
  queuedOffline: boolean;
}

const DRAFT_KEY = "pos-cart-v1";

export function PosTerminal() {
  const searchParams = useSearchParams();
  const {
    settings,
    onlineState,
    menuRev,
    ordersRev,
    triggerSync,
    refreshOutboxCount,
    hasCap,
  } = useAppContext();

  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemView[]>([]);
  const [tables, setTables] = useState<TableOption[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [orderType, setOrderType] = useState<OrderType>("dine_in");
  const [tableId, setTableId] = useState<string>("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [discountInput, setDiscountInput] = useState("0");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editingOrderNumber, setEditingOrderNumber] = useState<number | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [modifierItem, setModifierItem] = useState<MenuItemView | null>(null);
  const [chosenModIds, setChosenModIds] = useState<string[]>([]);
  const [lineNote, setLineNote] = useState("");

  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<PlacedConfirmation | null>(null);
  const [payOrder, setPayOrder] = useState<PayableOrder | null>(null);
  const [payPayments, setPayPayments] = useState<RecordedPayment[]>([]);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [printWidth, setPrintWidth] = useState<"58mm" | "80mm">("80mm");
  const [clockLabel, setClockLabel] = useState("");

  const searchRef = useRef<HTMLInputElement | null>(null);
  const loadedDraftRef = useRef(false);

  // Hydrate clock label on client to avoid SSR mismatch.
  useEffect(() => {
    const updateClock = () => {
      setClockLabel(
        new Date().toLocaleString([], {
          hour: "numeric",
          minute: "2-digit",
          month: "short",
          day: "numeric",
        })
      );
    };
    updateClock();
    const id = setInterval(updateClock, 30_000);
    return () => clearInterval(id);
  }, []);

  // Load saved IndexedDB draft once on mount.
  useEffect(() => {
    void loadDraft<{
      cart: CartLine[];
      orderType: OrderType;
      tableId: string;
      discountInput: string;
    }>(DRAFT_KEY).then((draft) => {
      if (draft?.data && draft.data.cart?.length > 0 && !searchParams.get("orderId")) {
        setCart(draft.data.cart);
        setOrderType(draft.data.orderType ?? "dine_in");
        if (draft.data.tableId) setTableId(draft.data.tableId);
        if (draft.data.discountInput) setDiscountInput(draft.data.discountInput);
      }
      loadedDraftRef.current = true;
    });
  }, [searchParams]);

  // Persist draft in IndexedDB when cart changes.
  useEffect(() => {
    if (!loadedDraftRef.current || editingOrderId) return;
    if (cart.length === 0) {
      void clearDraft(DRAFT_KEY);
    } else {
      void saveDraft(DRAFT_KEY, { cart, orderType, tableId, discountInput });
    }
  }, [cart, orderType, tableId, discountInput, editingOrderId]);

  const hydrateMenuAndTables = useCallback(async () => {
    try {
      const [menuRes, tableRes] = await Promise.all([
        fetch("/api/menu", { cache: "no-store" }),
        fetch("/api/tables", { cache: "no-store" }),
      ]);
      if (menuRes.ok) {
        const menuData = (await menuRes.json()) as {
          menuRev: number;
          categories: CategoryItem[];
          items: MenuItemView[];
        };
        setCategories(menuData.categories);
        setMenuItems(menuData.items);
        void saveMenuSnapshot(menuData.menuRev, {
          categories: menuData.categories,
          items: menuData.items,
        });
      }
      if (tableRes.ok) {
        const tableData = (await tableRes.json()) as { tables: TableOption[] };
        setTables(tableData.tables);
        const qpTable = searchParams.get("tableId");
        setTableId((prev) => {
          if (qpTable && tableData.tables.some((t) => t.id === qpTable)) return qpTable;
          if (prev && tableData.tables.some((t) => t.id === prev)) return prev;
          return tableData.tables[0]?.id ?? "";
        });
      }
    } catch {
      const cached = await loadMenuSnapshot<{
        categories: CategoryItem[];
        items: MenuItemView[];
      }>();
      if (cached?.data) {
        setCategories(cached.data.categories);
        setMenuItems(cached.data.items);
      }
    }
  }, [searchParams]);

  useEffect(() => {
    const id = setTimeout(() => {
      void hydrateMenuAndTables();
    }, 0);
    return () => clearTimeout(id);
  }, [hydrateMenuAndTables, menuRev, ordersRev]);

  // Load existing open order for round-2 add-ons or payment when ?orderId= is supplied.
  useEffect(() => {
    const orderIdParam = searchParams.get("orderId");
    if (!orderIdParam) return;
    void fetch(`/api/orders/${orderIdParam}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            order: {
              id: string;
              orderNumber: number;
              type: OrderType;
              tableId?: string;
              tableCode?: string;
              totalCents: number;
              paidCents: number;
              paymentStatus: string;
            };
            payments: RecordedPayment[];
          } | null
        ) => {
          if (!data) return;
          setEditingOrderId(data.order.id);
          setEditingOrderNumber(data.order.orderNumber);
          setOrderType(data.order.type);
          if (data.order.tableId) setTableId(data.order.tableId);
          setNotice(`Adding round-2 items to Order #${data.order.orderNumber}`);
          if (searchParams.get("pay") === "1") {
            setPayOrder(data.order);
            setPayPayments(data.payments);
          }
        }
      )
      .catch(() => undefined);
  }, [searchParams]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (selectedCategory !== "all" && item.categoryId !== selectedCategory) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [menuItems, selectedCategory, search]);

  const discountCents = useMemo(() => {
    const val = Number(discountInput);
    if (!Number.isFinite(val) || val <= 0) return 0;
    return Math.round(val * 100);
  }, [discountInput]);

  const totals = useMemo(() => {
    if (cart.length === 0) {
      return {
        subtotalCents: 0,
        discountCents: 0,
        serviceChargeCents: 0,
        taxCents: 0,
        totalCents: 0,
      };
    }
    return computeOrderTotals({
      items: cart.map((line) => ({
        unitPriceCents: line.unitPriceCents,
        qty: line.qty,
        modifierDeltasCents: line.modifiers.map((m) => m.priceDeltaCents),
      })),
      discountCents,
      taxBps: settings.taxBps,
      taxInclusive: settings.taxInclusive,
      serviceChargeBps: settings.serviceChargeBps,
      discountBeforeTax: settings.discountBeforeTax,
    });
  }, [cart, discountCents, settings]);

  const selectedTable = tables.find((t) => t.id === tableId);

  const addLineToCart = useCallback(
    (item: MenuItemView, modifiers: ModifierOption[], note: string) => {
      const modKey = modifiers
        .map((m) => m.id)
        .sort()
        .join(",");
      const key = `${item.id}|${modKey}|${note.trim()}`;
      setCart((prev) => {
        const idx = prev.findIndex((l) => l.key === key);
        if (idx >= 0) {
          return prev.map((l, i) => (i === idx ? { ...l, qty: l.qty + 1 } : l));
        }
        return [
          ...prev,
          {
            key,
            menuItemId: item.id,
            name: item.name,
            unitPriceCents: item.priceCents,
            qty: 1,
            modifiers,
            note: note.trim(),
          },
        ];
      });
    },
    []
  );

  function handleMenuClick(item: MenuItemView) {
    if (!item.isAvailable) return;
    if (item.modifiers.length > 0) {
      setModifierItem(item);
      setChosenModIds(
        item.modifiers.filter((m) => m.required).map((m) => m.id)
      );
      setLineNote("");
      return;
    }
    addLineToCart(item, [], "");
  }

  function updateQty(key: string, delta: number) {
    setCart((prev) =>
      prev
        .map((line) =>
          line.key === key ? { ...line, qty: line.qty + delta } : line
        )
        .filter((line) => line.qty > 0)
    );
  }

  function clearCart() {
    setCart([]);
    setDiscountInput("0");
    setEditingOrderId(null);
    setEditingOrderNumber(null);
    void clearDraft(DRAFT_KEY);
  }

  const submitOrder = useCallback(
    async ({ hold, openPay }: { hold: boolean; openPay: boolean }) => {
      if (cart.length === 0 || submitting) return;
      if (orderType === "dine_in" && !tableId) {
        setNotice("Select a table for Dine-In orders.");
        return;
      }

      setNotice(null);
      setSubmitting(true);
      const clientOrderId =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `ord-${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const itemsPayload = cart.map((line) => ({
        menuItemId: line.menuItemId,
        qty: line.qty,
        modifierIds: line.modifiers.map((m) => m.id),
        note: line.note,
      }));

      // Round-2 add-on path for existing order.
      if (editingOrderId) {
        try {
          const res = await fetch(`/api/orders/${editingOrderId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ items: itemsPayload }),
          });
          const data = (await res.json()) as {
            error?: string;
            order?: {
              id: string;
              orderNumber: number;
              totalCents: number;
              paidCents: number;
              paymentStatus: string;
            };
          };
          if (!res.ok) {
            setNotice(data.error ?? "Failed to add items");
            return;
          }
          clearCart();
          await triggerSync();
          if (openPay && data.order) {
            setPayOrder({
              id: data.order.id,
              orderNumber: data.order.orderNumber,
              tableCode: selectedTable?.code,
              totalCents: data.order.totalCents,
              paidCents: data.order.paidCents,
              paymentStatus: data.order.paymentStatus,
            });
            setPayPayments([]);
          } else {
            setConfirmation({
              orderId: data.order?.id,
              orderNumber: data.order?.orderNumber,
              tableCode: selectedTable?.code,
              totalCents: data.order?.totalCents ?? totals.totalCents,
              etaMinutes: 12,
              queuedOffline: false,
            });
          }
        } catch {
          setNotice("Network error adding round-2 items.");
        } finally {
          setSubmitting(false);
        }
        return;
      }

      const payload: Record<string, unknown> = {
        clientOrderId,
        type: orderType,
        ...(orderType === "dine_in" && tableId ? { tableId } : {}),
        ...(customerName.trim() || customerPhone.trim() || customerAddress.trim()
          ? {
              customer: {
                ...(customerName.trim() ? { name: customerName.trim() } : {}),
                ...(customerPhone.trim() ? { phone: customerPhone.trim() } : {}),
                ...(customerAddress.trim() ? { address: customerAddress.trim() } : {}),
              },
            }
          : {}),
        hold,
        discountCents,
        items: itemsPayload,
      };

      const isOffline =
        onlineState === "offline" ||
        (typeof navigator !== "undefined" && !navigator.onLine);

      if (isOffline) {
        if (openPay) {
          setNotice("Offline: save/place order to queue, then collect payment once online.");
          setSubmitting(false);
          return;
        }
        await enqueueOutbox({
          clientId: clientOrderId,
          kind: "order_create",
          url: "/api/orders",
          method: "POST",
          body: payload,
          createdAt: Date.now(),
        });
        await refreshOutboxCount();
        setConfirmation({
          tableCode: selectedTable?.code,
          totalCents: totals.totalCents,
          etaMinutes: 15,
          queuedOffline: true,
        });
        clearCart();
        setMobileCartOpen(false);
        setSubmitting(false);
        return;
      }

      try {
        const res = await fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as {
          error?: string;
          order?: {
            id: string;
            orderNumber: number;
            tableCode?: string;
            totalCents: number;
            paidCents: number;
            paymentStatus: string;
            prepEtaMinutes: number;
            subtotalCents: number;
            discountCents: number;
            serviceChargeCents: number;
            taxCents: number;
            taxBpsSnapshot: number;
            createdAt: string;
            type: string;
            items: Array<{
              name: string;
              qty: number;
              unitPriceCents: number;
              modifiers: Array<{ name: string; priceDeltaCents: number }>;
              note: string;
            }>;
          };
        };
        if (!res.ok) {
          setNotice(data.error ?? "Order submission failed");
          return;
        }

        const created = data.order!;
        setReceipt({
          businessName: settings.name,
          footer: settings.receiptFooter,
          currency: settings.currency,
          orderNumber: created.orderNumber,
          type: created.type,
          tableCode: created.tableCode,
          createdAt: created.createdAt,
          items: created.items,
          subtotalCents: created.subtotalCents,
          discountCents: created.discountCents,
          serviceChargeCents: created.serviceChargeCents,
          taxCents: created.taxCents,
          taxBpsSnapshot: created.taxBpsSnapshot,
          totalCents: created.totalCents,
        });

        clearCart();
        setMobileCartOpen(false);
        await triggerSync();
        await hydrateMenuAndTables();

        if (openPay && !hold) {
          setPayOrder({
            id: created.id,
            orderNumber: created.orderNumber,
            tableCode: created.tableCode,
            totalCents: created.totalCents,
            paidCents: created.paidCents,
            paymentStatus: created.paymentStatus,
          });
          setPayPayments([]);
        } else {
          setConfirmation({
            orderId: created.id,
            orderNumber: created.orderNumber,
            tableCode: created.tableCode,
            totalCents: created.totalCents,
            etaMinutes: created.prepEtaMinutes,
            queuedOffline: false,
          });
        }
      } catch {
        if (!openPay) {
          await enqueueOutbox({
            clientId: clientOrderId,
            kind: "order_create",
            url: "/api/orders",
            method: "POST",
            body: payload,
            createdAt: Date.now(),
          });
          await refreshOutboxCount();
          setConfirmation({
            tableCode: selectedTable?.code,
            totalCents: totals.totalCents,
            etaMinutes: 15,
            queuedOffline: true,
          });
          clearCart();
          setMobileCartOpen(false);
        } else {
          setNotice("Network error placing order.");
        }
      } finally {
        setSubmitting(false);
      }
    },
    [
      cart,
      submitting,
      orderType,
      tableId,
      editingOrderId,
      customerName,
      customerPhone,
      customerAddress,
      discountCents,
      onlineState,
      refreshOutboxCount,
      selectedTable,
      totals.totalCents,
      settings,
      triggerSync,
      hydrateMenuAndTables,
    ]
  );

  // Keyboard shortcuts: /, F2 hold, F9 pay, Esc close.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT");

      if (e.key === "Escape") {
        setModifierItem(null);
        setMobileCartOpen(false);
        setConfirmation(null);
        return;
      }
      if (e.key === "/" && !inField) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "F2") {
        e.preventDefault();
        void submitOrder({ hold: true, openPay: false });
      } else if (e.key === "F9") {
        e.preventDefault();
        void submitOrder({
          hold: false,
          openPay: hasCap("payments:capture"),
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasCap, submitOrder]);

  function handlePrintPreview() {
    if (!receipt && cart.length > 0) {
      setReceipt({
        businessName: settings.name,
        footer: settings.receiptFooter,
        currency: settings.currency,
        orderNumber: editingOrderNumber ?? 0,
        type: orderType,
        tableCode: selectedTable?.code,
        createdAt: new Date().toISOString(),
        items: cart.map((c) => ({
          name: c.name,
          qty: c.qty,
          unitPriceCents: c.unitPriceCents,
          modifiers: c.modifiers,
          note: c.note,
        })),
        subtotalCents: totals.subtotalCents,
        discountCents: totals.discountCents,
        serviceChargeCents: totals.serviceChargeCents,
        taxCents: totals.taxCents,
        taxBpsSnapshot: settings.taxBps,
        totalCents: totals.totalCents,
      });
    }
    setTimeout(() => window.print(), 60);
  }

  const totalItemCount = cart.reduce((sum, l) => sum + l.qty, 0);
  const dotHex = ONLINE_STATUS_STYLE[onlineState].dotHex;

  const cartPanel = (
    <div className="flex h-full flex-col bg-[#FFFFFF]">
      <div className="flex items-center justify-between gap-2 border-b-2 border-[#26221F] bg-[#FFEDCB] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="sticker-badge flex h-11 w-11 -rotate-3 items-center justify-center bg-[#FFFFFF] text-xl" aria-hidden="true">
            {editingOrderNumber ? "➕" : "🧾"}
          </span>
          <div>
            <h2 className="text-base font-black leading-tight text-[#26221F]">
              {editingOrderNumber ? `#${editingOrderNumber} ➕` : "🧾 Order"}
            </h2>
            <p className="flex items-center gap-1 text-xs font-bold text-[#77675A]">
              {orderType === "dine_in" && selectedTable ? (
                <>
                  <Armchair className="h-3.5 w-3.5" aria-hidden="true" />
                  {selectedTable.code}
                </>
              ) : (
                ORDER_TYPE_TABS.find((t) => t.id === orderType)?.label
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Receipt paper width"
            value={printWidth}
            onChange={(e) => setPrintWidth(e.target.value as "58mm" | "80mm")}
            className="min-h-[36px] rounded-full border-2 border-[#26221F] bg-[#FFFFFF] px-1.5 text-xs font-bold text-[#26221F]"
          >
            <option value="80mm">80mm</option>
            <option value="58mm">58mm</option>
          </select>
          <button
            type="button"
            aria-label="Clear cart"
            title="Clear cart"
            onClick={clearCart}
            className="sticker-btn flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl bg-[#FFFFFF] text-[#991B1B]"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {cart.length === 0 ? (
          <EmptyState emoji="🛒" title="Tap a dish to start" hint="Nothing here yet" />
        ) : (
          <ul className="space-y-2.5">
            {cart.map((line) => {
              const modDelta = line.modifiers.reduce(
                (s, m) => s + m.priceDeltaCents,
                0
              );
              const lineTotal = (line.unitPriceCents + modDelta) * line.qty;
              return (
                <li
                  key={line.key}
                  className="rounded-2xl border-2 border-[#26221F] p-2.5 shadow-[3px_3px_0_#26221F]"
                  style={{ backgroundColor: tileTone(line.name) }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      <FoodSticker name={line.name} className="text-2xl" />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-extrabold text-[#26221F]">
                          {line.name}
                        </div>
                        {line.modifiers.length > 0 && (
                          <div className="text-xs font-medium text-[#77675A]">
                            {line.modifiers.map((m) => m.name).join(", ")}
                          </div>
                        )}
                        {line.note && (
                          <div className="text-xs font-bold text-[#9A3412]">📝 {line.note}</div>
                        )}
                      </div>
                    </div>
                    <span className="sticker-badge shrink-0 bg-[#FFFFFF] px-2 py-0.5 text-sm font-black text-[#26221F]">
                      {formatMoney(lineTotal, settings.currency)}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Decrease ${line.name}`}
                        onClick={() => updateQty(line.key, -1)}
                        className="sticker-btn flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full bg-[#FFFFFF] text-[#26221F]"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="sticker-badge flex h-9 w-9 items-center justify-center bg-[#FFC531] text-base font-black text-[#26221F]">
                        {line.qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${line.name}`}
                        onClick={() => updateQty(line.key, 1)}
                        className="sticker-btn flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full bg-[#FFFFFF] text-[#26221F]"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${line.name}`}
                      title="Remove"
                      onClick={() => updateQty(line.key, -line.qty)}
                      className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full text-[#77675A] hover:text-[#991B1B]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-3 border-t-2 border-[#26221F] bg-[#FFF6E9] p-4">
        <div className="flex items-center justify-between text-xs font-bold text-[#77675A]">
          <label htmlFor="order-discount" className="flex items-center gap-1.5">
            <BadgePercent className="h-4 w-4 text-[#E8501E]" aria-hidden="true" />
            {settings.currency}
          </label>
          <input
            id="order-discount"
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            aria-label={`Discount (${settings.currency})`}
            value={discountInput}
            onChange={(e) => setDiscountInput(e.target.value)}
            className="min-h-[36px] w-24 rounded-full border-2 border-[#26221F] bg-[#FFFFFF] px-2 text-right text-xs font-bold text-[#26221F]"
          />
        </div>

        <div className="space-y-1 text-sm">
          <div className="flex justify-between text-[#77675A]">
            <span>Subtotal</span>
            <span>{formatMoney(totals.subtotalCents, settings.currency)}</span>
          </div>
          {totals.discountCents > 0 && (
            <div className="flex justify-between text-[#166534]">
              <span>Discount</span>
              <span>-{formatMoney(totals.discountCents, settings.currency)}</span>
            </div>
          )}
          {totals.serviceChargeCents > 0 && (
            <div className="flex justify-between text-[#77675A]">
              <span>Service</span>
              <span>{formatMoney(totals.serviceChargeCents, settings.currency)}</span>
            </div>
          )}
          <div className="flex justify-between text-[#77675A]">
            <span>
              Tax ({(settings.taxBps / 100).toFixed(2).replace(/\.00$/, "")}%)
            </span>
            <span>{formatMoney(totals.taxCents, settings.currency)}</span>
          </div>
          <div className="flex items-center justify-between border-t-2 border-dashed border-[#26221F] pt-2 text-lg font-black text-[#26221F]">
            <span>💰 Total</span>
            <span className="sticker-badge bg-[#FFC531] px-3 py-1 text-lg">{formatMoney(totals.totalCents, settings.currency)}</span>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            aria-label="Clear cart"
            title="Clear"
            disabled={cart.length === 0 || submitting}
            onClick={clearCart}
            className="sticker-btn flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl bg-[#FFFFFF] text-[#26221F] disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            <span className="text-[10px] font-extrabold">Clear</span>
          </button>
          <button
            type="button"
            aria-label="Hold order"
            title="Hold (F2)"
            disabled={cart.length === 0 || submitting}
            onClick={() => void submitOrder({ hold: true, openPay: false })}
            className="sticker-btn flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl bg-[#F97316] text-[#FFFFFF] disabled:opacity-50"
          >
            <PauseCircle className="h-4 w-4" />
            <span className="text-[10px] font-extrabold">Hold</span>
          </button>
          <button
            type="button"
            onClick={handlePrintPreview}
            className="sticker-btn flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl bg-[#FFFFFF] text-[#26221F]"
            aria-label="Print receipt"
            title="Print"
          >
            <Printer className="h-4 w-4" />
            <span className="text-[10px] font-extrabold">Print</span>
          </button>
          <button
            type="button"
            aria-label="Place order"
            title="Place (F9)"
            disabled={cart.length === 0 || submitting}
            onClick={() =>
              void submitOrder({
                hold: false,
                openPay: false,
              })
            }
            className="sticker-btn flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl bg-[#149A4C] px-1 text-[#FFFFFF] disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span className="text-[10px] font-extrabold">Place</span>
          </button>
        </div>

        {hasCap("payments:capture") && (
          <button
            type="button"
            disabled={cart.length === 0 || submitting}
            onClick={() => void submitOrder({ hold: false, openPay: true })}
            className="sticker-btn flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#E8501E] px-4 text-base font-black text-[#FFFFFF] disabled:opacity-50"
          >
            <Banknote className="h-5 w-5" aria-hidden="true" />
            {submitting
              ? "⏳…"
              : formatMoney(totals.totalCents, settings.currency)}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="flex h-[calc(100dvh-3.5rem)] flex-col md:h-screen md:flex-row">
        {/* Menu Side */}
        <div className="flex min-w-0 flex-1 flex-col bg-transparent">
          {/* Top Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="sticker-card flex items-center gap-1 rounded-full p-1" role="group" aria-label="Order type">
                {ORDER_TYPE_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = orderType === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={active}
                      aria-label={tab.label}
                      title={tab.label}
                      onClick={() => setOrderType(tab.id)}
                      className={`flex min-h-[40px] items-center gap-1.5 rounded-full border-2 px-3 text-sm font-extrabold transition ${
                        active
                          ? "-rotate-1 border-[#26221F] bg-[#FFC531] text-[#26221F] shadow-[2px_2px_0_#26221F]"
                          : "border-transparent text-[#77675A] hover:text-[#26221F]"
                      }`}
                    >
                      <span aria-hidden="true">{tab.emoji}</span>
                      <Icon className="hidden h-4 w-4 sm:block" aria-hidden="true" />
                      <span className="hidden sm:inline">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {orderType === "dine_in" && (
                <div className="relative">
                  <Armchair className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#E8501E]" aria-hidden="true" />
                  <select
                    aria-label="Select table"
                    value={tableId}
                    onChange={(e) => setTableId(e.target.value)}
                    className="sticker-btn min-h-[48px] rounded-full bg-[#FFFFFF] pl-9 pr-3 text-sm font-extrabold text-[#26221F]"
                  >
                    {tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.code} · 👥{t.seats}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#77675A]" />
                <input
                  ref={searchRef}
                  type="search"
                  aria-label="Search menu"
                  placeholder="🔍 …  ( / )"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="sticker-card min-h-[48px] w-44 rounded-full pl-11 pr-3 text-sm font-bold text-[#26221F] placeholder:text-[#B49B82] sm:w-64"
                />
              </div>
              <div className="hidden items-center gap-2 text-xs font-bold text-[#77675A] lg:flex">
                <Clock className="h-4 w-4" aria-hidden="true" />
                <span>{clockLabel}</span>
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full border border-[#26221F]"
                  style={{ backgroundColor: dotHex }}
                  title={ONLINE_STATUS_STYLE[onlineState].label}
                />
              </div>
            </div>
          </div>

          {orderType !== "dine_in" && (
            <div className="grid gap-2 px-4 pt-3 sm:grid-cols-3 sm:px-5">
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#77675A]" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Customer name (optional)"
                  placeholder="👤 Name (optional)"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="sticker-card min-h-[44px] w-full rounded-full py-2 pl-10 pr-3 text-sm font-bold text-[#26221F]"
                />
              </div>
              <div className="relative">
                <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#77675A]" aria-hidden="true" />
                <input
                  type="tel"
                  aria-label="Phone (optional)"
                  placeholder="📞 Phone (optional)"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="sticker-card min-h-[44px] w-full rounded-full py-2 pl-10 pr-3 text-sm font-bold text-[#26221F]"
                />
              </div>
              {orderType === "delivery" && (
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#77675A]" aria-hidden="true" />
                  <input
                    type="text"
                    aria-label="Address (optional)"
                    placeholder="📍 Address (optional)"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    className="sticker-card min-h-[44px] w-full rounded-full py-2 pl-10 pr-3 text-sm font-bold text-[#26221F]"
                  />
                </div>
              )}
            </div>
          )}

          {/* Category Tabs */}
          <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-3 sm:px-5">
            <button
              type="button"
              onClick={() => setSelectedCategory("all")}
              aria-pressed={selectedCategory === "all"}
              className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border-2 px-4 text-sm font-extrabold transition ${
                selectedCategory === "all"
                  ? "-rotate-1 border-[#26221F] bg-[#E8501E] text-[#FFFFFF] shadow-[3px_3px_0_#26221F]"
                  : "sticker-btn bg-[#FFFFFF] text-[#26221F]"
              }`}
            >
              <span aria-hidden="true">✨</span> All
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                aria-pressed={selectedCategory === cat.id}
                className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border-2 px-4 text-sm font-extrabold transition ${
                  selectedCategory === cat.id
                    ? "-rotate-1 border-[#26221F] bg-[#E8501E] text-[#FFFFFF] shadow-[3px_3px_0_#26221F]"
                    : "sticker-btn bg-[#FFFFFF] text-[#26221F]"
                }`}
              >
                <span aria-hidden="true">{foodEmoji(cat.name)}</span> {cat.name}
              </button>
            ))}
          </div>

          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="sticker-card mx-4 flex items-center justify-between gap-2 bg-[#FEF3C7] px-3 py-2 text-sm font-bold text-[#92400E] sm:mx-5"
            >
              <span>🔔 {notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Menu Grid */}
          <div className="flex-1 overflow-y-auto p-4 pb-40 pt-1 sm:px-5 md:pb-4">
            {filteredItems.length === 0 ? (
              <EmptyState emoji="🔍" title="No dishes found" hint="Try another search or category" />
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {filteredItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!item.isAvailable}
                    onClick={() => handleMenuClick(item)}
                    aria-label={`${item.name}, ${formatMoney(item.priceCents, settings.currency)}${item.isAvailable ? "" : ", unavailable"}`}
                    className={`sticker-tile flex flex-col overflow-hidden rounded-3xl bg-[#FFFFFF] text-left ${
                      item.isAvailable ? "" : "cursor-not-allowed opacity-60 saturate-0"
                    }`}
                  >
                    <div
                      className="relative flex aspect-[16/10] w-full items-center justify-center"
                      style={{ backgroundColor: tileTone(item.name) }}
                    >
                      {item.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <FoodSticker name={item.name} className="text-5xl drop-shadow-[2px_2px_0_rgba(38,34,31,0.25)]" />
                      )}
                      <span className="sticker-badge absolute bottom-2 left-2 flex items-center gap-0.5 bg-[#FFFFFF] px-1.5 py-0.5 text-[11px] font-extrabold text-[#26221F]">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {item.prepMinutes}m
                      </span>
                      {!item.isAvailable && (
                        <span className="sticker-badge absolute right-2 top-2 rotate-6 bg-[#EF4444] px-2 py-0.5 text-[11px] font-black text-[#FFFFFF]">
                          86&apos;d 🚫
                        </span>
                      )}
                    </div>
                    <div className="p-2.5">
                      <div className="line-clamp-2 min-h-[2.5em] text-sm font-extrabold leading-tight text-[#26221F]">
                        {item.name}
                      </div>
                      <div className="mt-1.5">
                        <span className="sticker-badge inline-block bg-[#FFC531] px-2 py-0.5 text-sm font-black text-[#26221F]">
                          {formatMoney(item.priceCents, settings.currency)}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Desktop Cart */}
        <aside className="hidden w-80 shrink-0 border-l-[3px] border-[#26221F] md:block lg:w-96">
          {cartPanel}
        </aside>
      </div>

      {/* Mobile Bottom Cart Bar (floats above the bottom tab bar) */}
      <div className="fixed inset-x-3 bottom-[84px] z-30 md:hidden">
        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          aria-label={`Open current order, ${totalItemCount} items, ${formatMoney(totals.totalCents, settings.currency)}`}
          className="sticker-btn flex min-h-[54px] w-full items-center justify-between rounded-full bg-[#E8501E] px-5 text-base font-black text-[#FFFFFF]"
        >
          <span className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5" aria-hidden="true" />
            🧾
            <span className="sticker-badge bg-[#FFC531] px-2 py-0.5 text-sm text-[#26221F]">{totalItemCount}</span>
          </span>
          <span>{formatMoney(totals.totalCents, settings.currency)}</span>
        </button>
      </div>

      {/* Mobile Cart Sheet */}
      {mobileCartOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Current order cart"
          className="fixed inset-0 z-50 flex flex-col justify-end bg-[#26221F]/60 md:hidden"
        >
          <div className="pop-in max-h-[88vh] overflow-hidden rounded-t-[28px] border-t-[3px] border-[#26221F] bg-[#FFFFFF]">
            <div className="flex justify-end px-2 pt-2">
              <button
                type="button"
                aria-label="Close cart"
                onClick={() => setMobileCartOpen(false)}
                className="sticker-btn flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full bg-[#FFC531] text-[#26221F]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="h-[75vh]">{cartPanel}</div>
          </div>
        </div>
      )}

      {/* Modifier Modal */}
      {modifierItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modifier-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#26221F]/60 p-4"
        >
          <div className="sticker-card pop-in w-full max-w-sm p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <span
                  className="sticker-badge flex h-14 w-14 -rotate-3 items-center justify-center"
                  style={{ backgroundColor: tileTone(modifierItem.name) }}
                  aria-hidden="true"
                >
                  <FoodSticker name={modifierItem.name} className="text-3xl" />
                </span>
                <div>
                  <h2 id="modifier-modal-title" className="text-base font-black text-[#26221F]">
                    {modifierItem.name}
                  </h2>
                  <p className="text-xs font-bold text-[#77675A]">
                    {formatMoney(modifierItem.priceCents, settings.currency)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close modifiers"
                onClick={() => setModifierItem(null)}
                className="sticker-btn flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full bg-[#FFFFFF] text-[#26221F]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2">
              {modifierItem.modifiers.map((mod) => {
                const checked = chosenModIds.includes(mod.id);
                return (
                  <label
                    key={mod.id}
                    className={`flex min-h-[48px] cursor-pointer items-center justify-between rounded-2xl border-2 border-[#26221F] px-3 py-2 text-sm transition ${
                      checked ? "bg-[#FFC531] shadow-[3px_3px_0_#26221F]" : "bg-[#FFFFFF]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setChosenModIds((prev) =>
                            prev.includes(mod.id)
                              ? prev.filter((id) => id !== mod.id)
                              : [...prev, mod.id]
                          )
                        }
                        className="h-5 w-5 accent-[#E8501E]"
                      />
                      <span className="font-extrabold text-[#26221F]">{mod.name}</span>
                    </span>
                    <span className="sticker-badge bg-[#FFFFFF] px-2 py-0.5 text-xs font-black text-[#26221F]">
                      {mod.priceDeltaCents > 0
                        ? `+${formatMoney(mod.priceDeltaCents, settings.currency)}`
                        : "🎁"}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="mt-3">
              <label htmlFor="line-note" className="mb-1 block text-xs font-bold text-[#77675A]">
                📝 Note
              </label>
              <input
                id="line-note"
                type="text"
                value={lineNote}
                onChange={(e) => setLineNote(e.target.value)}
                placeholder="No ice, allergies, extra sauce…"
                className="min-h-[44px] w-full rounded-full border-2 border-[#26221F] px-3 text-sm font-bold text-[#26221F]"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                const mods = modifierItem.modifiers.filter((m) =>
                  chosenModIds.includes(m.id)
                );
                addLineToCart(modifierItem, mods, lineNote);
                setModifierItem(null);
              }}
              className="sticker-btn mt-4 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full bg-[#E8501E] px-4 text-base font-black text-[#FFFFFF]"
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
              Add{chosenModIds.length > 0 ? ` (${chosenModIds.length})` : ""}
            </button>
          </div>
        </div>
      )}

      {/* Order Placed Confirmation Modal */}
      {confirmation && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-placed-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#26221F]/60 p-4"
        >
          <div className="sticker-card pop-in w-full max-w-xs p-6 text-center">
            <span className="sticker-badge mx-auto flex h-20 w-20 rotate-3 items-center justify-center bg-[#DCFCE7] text-4xl" aria-hidden="true">
              {confirmation.queuedOffline ? "📴" : "🎉"}
            </span>
            <CheckCircle2 className="mx-auto mt-2 h-8 w-8 text-[#149A4C]" aria-hidden="true" />
            <h2 id="order-placed-title" className="mt-1 text-xl font-black text-[#26221F]">
              {confirmation.queuedOffline ? "Saved offline" : "Order fired! 🔥"}
            </h2>
            {confirmation.orderNumber && (
              <div className="mt-1 text-sm font-extrabold text-[#77675A]">
                #{confirmation.orderNumber}
              </div>
            )}
            {confirmation.tableCode && (
              <span className="sticker-badge mt-2 inline-flex items-center gap-1 bg-[#FFC531] px-3 py-1 text-xs font-black text-[#26221F]">
                <Armchair className="h-3.5 w-3.5" aria-hidden="true" />
                {confirmation.tableCode}
              </span>
            )}
            <div className="sticker-badge mt-3 inline-block bg-[#FFF6E9] px-3 py-1 text-lg font-black text-[#26221F]">
              💰 {formatMoney(confirmation.totalCents, settings.currency)}
            </div>
            <div className="mt-2 flex items-center justify-center gap-1 text-xs font-bold text-[#77675A]">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>≈ {confirmation.etaMinutes} min</span>
            </div>
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setConfirmation(null)}
                className="sticker-btn flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#FFC531] text-base font-black text-[#26221F]"
              >
                <Plus className="h-5 w-5" aria-hidden="true" />
                New order
              </button>
              {!confirmation.queuedOffline && (
                <button
                  type="button"
                  onClick={handlePrintPreview}
                  className="sticker-btn flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#FFFFFF] text-sm font-extrabold text-[#26221F]"
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  🖨️ Receipt
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <PaymentModal
        open={Boolean(payOrder)}
        order={payOrder}
        currency={settings.currency}
        isOffline={onlineState === "offline"}
        existingPayments={payPayments}
        onClose={() => setPayOrder(null)}
        onPaid={(result) => {
          setPayOrder((prev) =>
            prev
              ? {
                  ...prev,
                  paidCents: result.paidCents,
                  paymentStatus: result.paymentStatus,
                }
              : prev
          );
          void triggerSync();
        }}
        onPrint={handlePrintPreview}
      />

      <ReceiptPrint receipt={receipt} width={printWidth} />
    </>
  );
}
