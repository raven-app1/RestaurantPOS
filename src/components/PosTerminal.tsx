"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Trash2,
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
      <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
        <div>
          <h2 className="text-sm font-bold text-[#0F172A]">
            {editingOrderNumber ? `Order #${editingOrderNumber} (Add-on)` : "Current Order"}
          </h2>
          <p className="text-xs text-[#64748B]">
            {orderType === "dine_in" && selectedTable
              ? `Table ${selectedTable.code}`
              : orderType.replace("_", " ").toUpperCase()}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <select
            aria-label="Receipt paper width"
            value={printWidth}
            onChange={(e) => setPrintWidth(e.target.value as "58mm" | "80mm")}
            className="min-h-[36px] rounded border border-[#E5E7EB] bg-[#F8FAFC] px-1.5 text-xs text-[#0F172A]"
          >
            <option value="80mm">80mm</option>
            <option value="58mm">58mm</option>
          </select>
          <button
            type="button"
            aria-label="Clear cart"
            onClick={clearCart}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F3F4F6] hover:text-[#991B1B]"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {cart.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center text-center text-sm text-[#64748B]">
            <ShoppingBag className="mb-2 h-8 w-8 text-[#CBD5E1]" />
            <span>Tap menu items to start order</span>
          </div>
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
                  className="rounded-xl border border-[#E5E7EB] p-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#0F172A]">
                        {line.name}
                      </div>
                      {line.modifiers.length > 0 && (
                        <div className="text-xs text-[#64748B]">
                          {line.modifiers.map((m) => m.name).join(", ")}
                        </div>
                      )}
                      {line.note && (
                        <div className="text-xs text-[#9A3412]">Note: {line.note}</div>
                      )}
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-[#0F172A]">
                      {formatMoney(lineTotal, settings.currency)}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Decrease ${line.name}`}
                        onClick={() => updateQty(line.key, -1)}
                        className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F3F4F6] text-[#0F172A]"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-6 text-center text-sm font-semibold">
                        {line.qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${line.name}`}
                        onClick={() => updateQty(line.key, 1)}
                        className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F3F4F6] text-[#0F172A]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateQty(line.key, -line.qty)}
                      className="min-h-[38px] px-2 text-xs text-[#64748B] hover:text-[#991B1B]"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-3 border-t border-[#E5E7EB] bg-[#F8FAFC] p-4">
        <div className="flex items-center justify-between text-xs text-[#64748B]">
          <label htmlFor="order-discount">Discount ({settings.currency})</label>
          <input
            id="order-discount"
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={discountInput}
            onChange={(e) => setDiscountInput(e.target.value)}
            className="min-h-[36px] w-24 rounded-md border border-[#E5E7EB] bg-[#FFFFFF] px-2 text-right text-xs text-[#0F172A]"
          />
        </div>

        <div className="space-y-1 text-sm">
          <div className="flex justify-between text-[#64748B]">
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
            <div className="flex justify-between text-[#64748B]">
              <span>Service</span>
              <span>{formatMoney(totals.serviceChargeCents, settings.currency)}</span>
            </div>
          )}
          <div className="flex justify-between text-[#64748B]">
            <span>
              Tax ({(settings.taxBps / 100).toFixed(2).replace(/\.00$/, "")}%)
            </span>
            <span>{formatMoney(totals.taxCents, settings.currency)}</span>
          </div>
          <div className="flex justify-between border-t border-[#E5E7EB] pt-2 text-lg font-bold text-[#0F172A]">
            <span>Total</span>
            <span>{formatMoney(totals.totalCents, settings.currency)}</span>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            disabled={cart.length === 0 || submitting}
            onClick={clearCart}
            className="min-h-[44px] rounded-lg bg-[#F3F4F6] text-xs font-semibold text-[#0F172A] disabled:opacity-50"
          >
            Clear
          </button>
          <button
            type="button"
            disabled={cart.length === 0 || submitting}
            onClick={() => void submitOrder({ hold: true, openPay: false })}
            className="min-h-[44px] rounded-lg bg-[#F97316] text-xs font-semibold text-[#FFFFFF] disabled:opacity-50"
          >
            Hold
          </button>
          <button
            type="button"
            onClick={handlePrintPreview}
            className="flex min-h-[44px] items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] text-[#0F172A]"
            aria-label="Print receipt"
          >
            <Printer className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={cart.length === 0 || submitting}
            onClick={() =>
              void submitOrder({
                hold: false,
                openPay: false,
              })
            }
            className="min-h-[44px] rounded-lg bg-[#22C55E] px-1 text-xs font-bold text-[#FFFFFF] disabled:opacity-50"
          >
            Place
          </button>
        </div>

        {hasCap("payments:capture") && (
          <button
            type="button"
            disabled={cart.length === 0 || submitting}
            onClick={() => void submitOrder({ hold: false, openPay: true })}
            className="min-h-[48px] w-full rounded-lg bg-[#22C55E] px-4 text-sm font-bold text-[#FFFFFF] transition hover:bg-[#16A34A] disabled:opacity-50"
          >
            {submitting
              ? "Submitting..."
              : `Pay (${formatMoney(totals.totalCents, settings.currency)})`}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="flex h-[calc(100vh-3.5rem)] flex-col md:h-screen md:flex-row">
        {/* Menu Side */}
        <div className="flex min-w-0 flex-1 flex-col bg-[#F8FAFC]">
          {/* Top Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] bg-[#FFFFFF] px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Order type"
                value={orderType}
                onChange={(e) => setOrderType(e.target.value as OrderType)}
                className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 text-sm font-medium text-[#0F172A]"
              >
                <option value="dine_in">Dine In</option>
                <option value="takeaway">Takeaway</option>
                <option value="delivery">Delivery</option>
              </select>

              {orderType === "dine_in" && (
                <select
                  aria-label="Select table"
                  value={tableId}
                  onChange={(e) => setTableId(e.target.value)}
                  className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 text-sm font-medium text-[#0F172A]"
                >
                  {tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      Table {t.code} ({t.seats} pax)
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                <input
                  ref={searchRef}
                  type="search"
                  placeholder="Search menu (/)"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="min-h-[44px] w-44 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] pl-9 pr-3 text-sm text-[#0F172A] sm:w-56"
                />
              </div>
              <div className="hidden items-center gap-2 text-xs text-[#64748B] lg:flex">
                <span>{clockLabel}</span>
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: dotHex }}
                  title={ONLINE_STATUS_STYLE[onlineState].label}
                />
              </div>
            </div>
          </div>

          {orderType !== "dine_in" && (
            <div className="grid gap-2 border-b border-[#E5E7EB] bg-[#FFFFFF] px-4 py-2 sm:grid-cols-3">
              <input
                type="text"
                placeholder="Customer name (optional)"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E5E7EB] px-3 text-xs text-[#0F172A]"
              />
              <input
                type="tel"
                placeholder="Phone (optional)"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E5E7EB] px-3 text-xs text-[#0F172A]"
              />
              {orderType === "delivery" && (
                <input
                  type="text"
                  placeholder="Address (optional)"
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-[#E5E7EB] px-3 text-xs text-[#0F172A]"
                />
              )}
            </div>
          )}

          {/* Category Tabs */}
          <div className="flex gap-2 overflow-x-auto border-b border-[#E5E7EB] bg-[#FFFFFF] px-4 py-2.5">
            <button
              type="button"
              onClick={() => setSelectedCategory("all")}
              className={`min-h-[40px] shrink-0 rounded-full px-4 text-sm font-semibold transition ${
                selectedCategory === "all"
                  ? "bg-[#2563EB] text-[#FFFFFF]"
                  : "bg-[#F3F4F6] text-[#0F172A] hover:bg-[#E5E7EB]"
              }`}
            >
              All
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`min-h-[40px] shrink-0 rounded-full px-4 text-sm font-semibold transition ${
                  selectedCategory === cat.id
                    ? "bg-[#2563EB] text-[#FFFFFF]"
                    : "bg-[#F3F4F6] text-[#0F172A] hover:bg-[#E5E7EB]"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="mx-4 mt-3 flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#FEF3C7] px-3 py-2 text-sm text-[#92400E]"
            >
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="ml-2 p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Menu Grid */}
          <div className="flex-1 overflow-y-auto p-4 pb-24 md:pb-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {filteredItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={!item.isAvailable}
                  onClick={() => handleMenuClick(item)}
                  className={`flex flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] text-left shadow-sm transition ${
                    item.isAvailable
                      ? "hover:border-[#2563EB] hover:shadow"
                      : "cursor-not-allowed opacity-55"
                  }`}
                >
                  <div className="relative aspect-[16/10] w-full bg-[#F3F4F6]">
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#94A3B8]">
                        <UtensilsCrossed className="h-8 w-8" />
                      </div>
                    )}
                    {!item.isAvailable && (
                      <span className="absolute right-2 top-2 rounded bg-[#FEE2E2] px-2 py-0.5 text-[11px] font-bold text-[#991B1B]">
                        86&apos;d
                      </span>
                    )}
                  </div>
                  <div className="p-2.5">
                    <div className="truncate text-sm font-semibold text-[#0F172A]">
                      {item.name}
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-[#2563EB]">
                      {formatMoney(item.priceCents, settings.currency)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Desktop Cart */}
        <aside className="hidden w-80 shrink-0 border-l border-[#E5E7EB] md:block lg:w-96">
          {cartPanel}
        </aside>
      </div>

      {/* Mobile Bottom Cart Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E5E7EB] bg-[#FFFFFF] p-3 shadow-lg md:hidden">
        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          className="flex min-h-[48px] w-full items-center justify-between rounded-xl bg-[#22C55E] px-4 text-sm font-bold text-[#FFFFFF]"
        >
          <span>Current Order ({totalItemCount})</span>
          <span>{formatMoney(totals.totalCents, settings.currency)}</span>
        </button>
      </div>

      {/* Mobile Cart Sheet */}
      {mobileCartOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Current order cart"
          className="fixed inset-0 z-50 flex flex-col justify-end bg-[#0F172A]/60 md:hidden"
        >
          <div className="max-h-[88vh] overflow-hidden rounded-t-2xl bg-[#FFFFFF]">
            <div className="flex justify-end border-b border-[#E5E7EB] px-2 pt-2">
              <button
                type="button"
                aria-label="Close cart"
                onClick={() => setMobileCartOpen(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#64748B]"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="modifier-modal-title" className="text-base font-bold text-[#0F172A]">
                  {modifierItem.name}
                </h2>
                <p className="text-xs text-[#64748B]">
                  Base {formatMoney(modifierItem.priceCents, settings.currency)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modifiers"
                onClick={() => setModifierItem(null)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#64748B]"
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
                    className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                  >
                    <span className="flex items-center gap-2">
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
                        className="h-4 w-4 accent-[#2563EB]"
                      />
                      <span className="font-medium text-[#0F172A]">{mod.name}</span>
                    </span>
                    <span className="text-xs text-[#64748B]">
                      {mod.priceDeltaCents > 0
                        ? `+${formatMoney(mod.priceDeltaCents, settings.currency)}`
                        : "Free"}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="mt-3">
              <label htmlFor="line-note" className="mb-1 block text-xs text-[#64748B]">
                Kitchen Note
              </label>
              <input
                id="line-note"
                type="text"
                value={lineNote}
                onChange={(e) => setLineNote(e.target.value)}
                placeholder="No ice, allergies, extra sauce..."
                className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#0F172A]"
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
              className="mt-4 min-h-[44px] w-full rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-[#FFFFFF]"
            >
              Add to Order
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
        >
          <div className="w-full max-w-xs rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-6 text-center shadow-xl">
            <CheckCircle2 className="mx-auto h-14 w-14 text-[#22C55E]" />
            <h2 id="order-placed-title" className="mt-3 text-xl font-bold text-[#0F172A]">
              {confirmation.queuedOffline ? "Queued Offline" : "Order Placed!"}
            </h2>
            {confirmation.orderNumber && (
              <div className="mt-1 text-sm font-semibold text-[#64748B]">
                Order #{confirmation.orderNumber}
              </div>
            )}
            {confirmation.tableCode && (
              <span className="mt-2 inline-block rounded-full bg-[#DCFCE7] px-3 py-1 text-xs font-semibold text-[#166534]">
                Table {confirmation.tableCode}
              </span>
            )}
            <div className="mt-3 text-lg font-bold text-[#0F172A]">
              Total: {formatMoney(confirmation.totalCents, settings.currency)}
            </div>
            <div className="mt-1 flex items-center justify-center gap-1 text-xs text-[#64748B]">
              <Clock className="h-3.5 w-3.5" />
              <span>Estimated Time ≈ {confirmation.etaMinutes} min</span>
            </div>
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setConfirmation(null)}
                className="min-h-[44px] w-full rounded-lg bg-[#2563EB] text-sm font-semibold text-[#FFFFFF]"
              >
                Done
              </button>
              {!confirmation.queuedOffline && (
                <button
                  type="button"
                  onClick={handlePrintPreview}
                  className="min-h-[44px] w-full rounded-lg bg-[#F3F4F6] text-sm font-semibold text-[#0F172A]"
                >
                  Print Receipt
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
