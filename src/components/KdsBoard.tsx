"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Armchair,
  Bell,
  BellOff,
  Bike,
  CheckCheck,
  ChefHat,
  Clock,
  Flame,
  PauseCircle,
  Play,
  RefreshCw,
  ShoppingBag,
} from "lucide-react";
import { useAppContext } from "@/components/Shell.tsx";
import { EmptyState, FoodSticker, KitchenPill, tileTone } from "@/components/ui.tsx";
import { createClientId, enqueueOutbox } from "@/lib/offline-queue.ts";
import type { KitchenStatus } from "@/lib/status.ts";

interface KdsOrderItem {
  name: string;
  qty: number;
  modifiers: Array<{ id: string; name: string }>;
  note: string;
  kitchenBatch: number;
}

interface KdsOrder {
  id: string;
  orderNumber: number;
  type: string;
  tableCode?: string;
  kitchenStatus: KitchenStatus;
  prepEtaMinutes: number;
  createdAt: string;
  items: KdsOrderItem[];
}

function playChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.32);
  } catch {
    // Ignore audio errors when autoplay is blocked before first gesture.
  }
}

export function KdsBoard() {
  const { ordersRev, onlineState, triggerSync, refreshOutboxCount } = useAppContext();
  const [orders, setOrders] = useState<KdsOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [muted, setMuted] = useState(false);
  const [filter, setFilter] = useState<"active" | "held">("active");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [notice, setNotice] = useState<string | null>(null);
  const knownNewIdsRef = useRef<Set<string>>(new Set());
  const initialLoadedRef = useRef(false);

  const loadOrders = useCallback(async () => {
    try {
      const statuses =
        filter === "held" ? "held" : "new,preparing,ready";
      const res = await fetch(
        `/api/orders?kitchenStatus=${statuses}&sort=asc&limit=50`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { orders: KdsOrder[] };
      setOrders(data.orders);

      const newIds = new Set(
        data.orders.filter((o) => o.kitchenStatus === "new").map((o) => o.id)
      );
      if (initialLoadedRef.current && !muted) {
        for (const id of newIds) {
          if (!knownNewIdsRef.current.has(id)) {
            playChime();
            break;
          }
        }
      }
      knownNewIdsRef.current = newIds;
      initialLoadedRef.current = true;
    } finally {
      setLoading(false);
    }
  }, [filter, muted]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders, ordersRev]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  async function advanceOrder(order: KdsOrder, nextStatus: KitchenStatus) {
    setNotice(null);
    setOrders((prev) =>
      nextStatus === "served"
        ? prev.filter((o) => o.id !== order.id)
        : prev.map((o) =>
            o.id === order.id ? { ...o, kitchenStatus: nextStatus } : o
          )
    );

    if (onlineState === "offline" || (typeof navigator !== "undefined" && !navigator.onLine)) {
      const ts = new Date().getTime();
      await enqueueOutbox({
        clientId: `kds-${order.id}-${nextStatus}-${createClientId("kds")}`,
        kind: "kds_status",
        url: `/api/orders/${order.id}/status`,
        method: "PATCH",
        body: { status: nextStatus },
        createdAt: ts,
      });
      await refreshOutboxCount();
      setNotice(`Queued status "${nextStatus}" for #${order.orderNumber} offline.`);
      return;
    }

    try {
      const res = await fetch(`/api/orders/${order.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const errData = (await res.json()) as { error?: string };
        setNotice(errData.error ?? "Status update failed");
        await loadOrders();
        return;
      }
      await triggerSync();
      await loadOrders();
    } catch {
      const ts = new Date().getTime();
      await enqueueOutbox({
        clientId: `kds-${order.id}-${nextStatus}-${createClientId("kds")}`,
        kind: "kds_status",
        url: `/api/orders/${order.id}/status`,
        method: "PATCH",
        body: { status: nextStatus },
        createdAt: ts,
      });
      await refreshOutboxCount();
      setNotice(`Network lost. Queued status "${nextStatus}" for #${order.orderNumber}.`);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="sticker-badge flex h-12 w-12 -rotate-3 items-center justify-center bg-[#E8501E] text-2xl" aria-hidden="true">
            👨‍🍳
          </span>
          <div>
            <h1 className="flex items-center gap-2 text-xl font-black tracking-tight text-[#26221F]">
              Kitchen
              <ChefHat className="h-5 w-5 text-[#E8501E]" aria-hidden="true" />
            </h1>
            <p className="text-xs font-bold text-[#77675A]">🔄 live · ⏱️ ETA</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="sticker-card flex rounded-full p-1" role="group" aria-label="Ticket filter">
            <button
              type="button"
              aria-pressed={filter === "active"}
              onClick={() => setFilter("active")}
              className={`flex min-h-[40px] items-center gap-1.5 rounded-full border-2 px-3 text-xs font-extrabold ${
                filter === "active"
                  ? "-rotate-1 border-[#26221F] bg-[#E8501E] text-[#FFFFFF] shadow-[2px_2px_0_#26221F]"
                  : "border-transparent text-[#77675A]"
              }`}
            >
              <Flame className="h-4 w-4" aria-hidden="true" /> Active
            </button>
            <button
              type="button"
              aria-pressed={filter === "held"}
              onClick={() => setFilter("held")}
              className={`flex min-h-[40px] items-center gap-1.5 rounded-full border-2 px-3 text-xs font-extrabold ${
                filter === "held"
                  ? "-rotate-1 border-[#26221F] bg-[#F97316] text-[#FFFFFF] shadow-[2px_2px_0_#26221F]"
                  : "border-transparent text-[#77675A]"
              }`}
            >
              <PauseCircle className="h-4 w-4" aria-hidden="true" /> Held
            </button>
          </div>
          <button
            type="button"
            aria-label={muted ? "Unmute chime" : "Mute chime"}
            title={muted ? "Unmute chime" : "Mute chime"}
            onClick={() => setMuted((m) => !m)}
            className={`sticker-btn flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#26221F] ${muted ? "bg-[#FEE2E2]" : "bg-[#FFC531]"}`}
          >
            {muted ? <BellOff className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
          </button>
          <button
            type="button"
            aria-label="Refresh kitchen tickets"
            title="Refresh"
            onClick={() => void loadOrders()}
            className="sticker-btn flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[#FFFFFF] text-[#26221F]"
          >
            <RefreshCw className="h-5 w-5" />
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="sticker-card flex items-center gap-2 bg-[#FEF3C7] px-3 py-2 text-sm font-bold text-[#92400E]"
        >
          🔔 {notice}
        </div>
      )}

      {loading ? (
        <div className="sticker-card p-8">
          <EmptyState emoji="👨‍🍳" title="Firing up…" />
        </div>
      ) : orders.length === 0 ? (
        <div className="sticker-card p-8">
          <EmptyState
            emoji={filter === "held" ? "⏸️" : "🎉"}
            title={filter === "held" ? "Nothing held" : "All clear!"}
            hint={filter === "held" ? "No paused tickets" : "No active tickets — enjoy the calm"}
          />
        </div>
      ) : (
        <div
          aria-live="polite"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {orders.map((order) => {
            const elapsedMin = Math.max(
              0,
              Math.floor((nowMs - new Date(order.createdAt).getTime()) / 60_000)
            );
            const isOverdue =
              order.kitchenStatus !== "ready" &&
              order.kitchenStatus !== "held" &&
              elapsedMin >= order.prepEtaMinutes;
            const progress = Math.min(100, Math.round((elapsedMin / Math.max(1, order.prepEtaMinutes)) * 100));
            const TypeIcon =
              order.type === "delivery" ? Bike : order.type === "takeaway" ? ShoppingBag : Armchair;

            return (
              <article
                key={order.id}
                className={`pop-in flex flex-col justify-between rounded-3xl border-[3px] bg-[#FFFFFF] p-4 shadow-[5px_5px_0_#26221F] ${isOverdue ? "animate-pulse" : ""}`}
                style={{ borderColor: isOverdue ? "#EF4444" : "#26221F" }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="sticker-badge -rotate-2 bg-[#26221F] px-2.5 py-1 text-base font-black text-[#FFC531]">
                          #{order.orderNumber}
                        </span>
                        <span className="flex items-center gap-1 text-sm font-extrabold text-[#77675A]">
                          <TypeIcon className="h-4 w-4" aria-hidden="true" />
                          {order.tableCode ?? order.type.replace("_", " ")}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center gap-1.5 text-xs font-bold text-[#77675A]">
                        <Clock className="h-4 w-4" aria-hidden="true" />
                        <span className={isOverdue ? "text-[#991B1B]" : ""}>
                          {elapsedMin}m / {order.prepEtaMinutes}m
                        </span>
                        {isOverdue && <span aria-hidden="true">🚨</span>}
                      </div>
                      <div
                        className="mt-1.5 h-2.5 w-36 overflow-hidden rounded-full border border-[#26221F] bg-[#FFEDCB]"
                        role="progressbar"
                        aria-valuenow={progress}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`${elapsedMin} of ${order.prepEtaMinutes} minutes elapsed`}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(4, progress)}%`,
                            backgroundColor: isOverdue ? "#EF4444" : progress > 70 ? "#F59E0B" : "#149A4C",
                          }}
                        />
                      </div>
                    </div>
                    <KitchenPill status={order.kitchenStatus} overdue={isOverdue} className="rotate-2" />
                  </div>

                  <ul className="mt-3 space-y-2 border-t-2 border-dashed border-[#EBD9BE] pt-3 text-sm text-[#26221F]">
                    {order.items.map((item, idx) => (
                      <li key={idx} className="flex flex-col">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 font-extrabold">
                            <span
                              className="sticker-badge flex h-8 w-8 shrink-0 items-center justify-center text-sm"
                              style={{ backgroundColor: tileTone(item.name) }}
                              aria-hidden="true"
                            >
                              <FoodSticker name={item.name} className="text-base" />
                            </span>
                            <span className="sticker-badge bg-[#FFC531] px-1.5 py-0.5 text-xs font-black">
                              {item.qty}×
                            </span>
                            {item.name}
                          </span>
                          {item.kitchenBatch > 1 && (
                            <span className="sticker-badge bg-[#DBEAFE] px-1.5 py-0.5 text-[10px] font-black text-[#C2410C]">
                              🔁{item.kitchenBatch}
                            </span>
                          )}
                        </div>
                        {item.modifiers.length > 0 && (
                          <span className="pl-10 text-xs font-medium text-[#77675A]">
                            + {item.modifiers.map((m) => m.name).join(", ")}
                          </span>
                        )}
                        {item.note && (
                          <span className="sticker-badge ml-10 mt-1 inline-flex w-fit -rotate-1 bg-[#FEF3C7] px-2 py-0.5 text-xs font-bold text-[#9A3412]">
                            📝 {item.note}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-4 flex gap-2">
                  {order.kitchenStatus === "held" && (
                    <button
                      type="button"
                      onClick={() => void advanceOrder(order, "new")}
                      className="sticker-btn flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-[#E8501E] px-3 text-base font-black text-[#FFFFFF]"
                    >
                      <Play className="h-5 w-5" aria-hidden="true" /> Fire 🔥
                    </button>
                  )}
                  {order.kitchenStatus === "new" && (
                    <button
                      type="button"
                      onClick={() => void advanceOrder(order, "preparing")}
                      className="sticker-btn flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-[#FFC531] px-3 text-base font-black text-[#26221F]"
                    >
                      <ChefHat className="h-5 w-5" aria-hidden="true" /> Start
                    </button>
                  )}
                  {order.kitchenStatus === "preparing" && (
                    <button
                      type="button"
                      onClick={() => void advanceOrder(order, "ready")}
                      className="sticker-btn flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-[#149A4C] px-3 text-base font-black text-[#FFFFFF]"
                    >
                      <Bell className="h-5 w-5" aria-hidden="true" /> Ready 🔔
                    </button>
                  )}
                  {order.kitchenStatus === "ready" && (
                    <button
                      type="button"
                      onClick={() => void advanceOrder(order, "served")}
                      className="sticker-btn flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-[#26221F] px-3 text-base font-black text-[#FFFFFF]"
                    >
                      <CheckCheck className="h-5 w-5" aria-hidden="true" /> Served ✓
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
