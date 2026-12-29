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
import { STATUS_STYLE, type KitchenStatus } from "@/lib/status.ts";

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
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-white shadow-[0_12px_24px_-10px_rgb(188_74_31/0.8)]" aria-hidden="true"><ChefHat className="h-6 w-6" /></span>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-ink">Kitchen</h1>
            <p className="text-xs font-bold text-muted">Live tickets against prep ETA</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="sticker-card flex rounded-full p-1" role="group" aria-label="Ticket filter">
            <button
              type="button"
              aria-pressed={filter === "active"}
              onClick={() => setFilter("active")}
              className={`flex min-h-[40px] items-center gap-1.5 rounded-full border-2 px-3 text-xs font-extrabold ${
                filter === "active"
                  ? "border-transparent bg-primary text-white shadow-[0_10px_24px_-10px_rgb(188_74_31/0.8)]"
                  : "border-transparent text-muted"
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
                  ? "border-transparent bg-gold text-coal"
                  : "border-transparent text-muted"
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
            className={`sticker-btn flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-coal ${muted ? "bg-[#FEE2E2]" : "bg-gold"}`}
          >
            {muted ? <BellOff className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
          </button>
          <button
            type="button"
            aria-label="Refresh kitchen tickets"
            title="Refresh"
            onClick={() => void loadOrders()}
            className="sticker-btn flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-surface text-ink"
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
           {notice}
        </div>
      )}

      {loading ? (
        <div className="sticker-card p-8">
          <EmptyState emoji="" title="Firing up…" />
        </div>
      ) : orders.length === 0 ? (
        <div className="sticker-card p-8">
          <EmptyState
            emoji={filter === "held" ? "" : ""}
            title={filter === "held" ? "Nothing held" : "All clear!"}
            hint={filter === "held" ? "No paused tickets" : "No active tickets. Enjoy the calm."}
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
                className="ticket-in flex flex-col justify-between overflow-hidden rounded-3xl border border-border-subtle bg-surface p-4 shadow-[0_2px_6px_rgb(90_40_10/0.06),0_20px_40px_-24px_rgb(120_53_15/0.4)]"
                style={{ borderTop: `6px solid ${isOverdue ? "#DC2626" : STATUS_STYLE[order.kitchenStatus].accentHex}` }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-navy px-3 py-1 font-display text-xl font-extrabold text-gold">
                          #{order.orderNumber}
                        </span>
                        <span className="flex items-center gap-1 text-sm font-extrabold text-muted">
                          <TypeIcon className="h-4 w-4" aria-hidden="true" />
                          {order.tableCode ?? order.type.replace("_", " ")}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center gap-1.5 text-xs font-bold text-muted">
                        <Clock className="h-4 w-4" aria-hidden="true" />
                        <span className={isOverdue ? "text-[#991B1B]" : ""}>
                          {elapsedMin}m / {order.prepEtaMinutes}m
                        </span>
                        {isOverdue && <span aria-hidden="true"></span>}
                      </div>
                      <div
                        className="mt-1.5 h-2.5 w-36 overflow-hidden rounded-full border border-border-subtle bg-neutral-btn"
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
                            backgroundColor: isOverdue ? "#EF4444" : progress > 70 ? "#F59E0B" : "#3F7A52",
                          }}
                        />
                      </div>
                    </div>
                    <KitchenPill status={order.kitchenStatus} overdue={isOverdue} className="" />
                  </div>

                  <ul className="mt-3 space-y-2 border-t-2 border-dashed border-border-subtle pt-3 text-sm text-ink">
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
                            <span className="sticker-badge bg-gold px-1.5 py-0.5 text-xs font-black text-coal">
                              {item.qty}×
                            </span>
                            {item.name}
                          </span>
                          {item.kitchenBatch > 1 && (
                            <span className="sticker-badge bg-sand px-1.5 py-0.5 text-[10px] font-extrabold text-primary">
                              {item.kitchenBatch}
                            </span>
                          )}
                        </div>
                        {item.modifiers.length > 0 && (
                          <span className="pl-10 text-xs font-medium text-muted">
                            + {item.modifiers.map((m) => m.name).join(", ")}
                          </span>
                        )}
                        {item.note && (
                          <span className="sticker-badge ml-10 mt-1 inline-flex w-fit bg-[#FEF3C7] px-2 py-0.5 text-xs font-bold text-primary">
                             {item.note}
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
                      className="sticker-btn flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-primary px-3 text-base font-black text-white"
                    >
                      <Play className="h-5 w-5" aria-hidden="true" /> Fire 
                    </button>
                  )}
                  {order.kitchenStatus === "new" && (
                    <button
                      type="button"
                      onClick={() => void advanceOrder(order, "preparing")}
                      className="sticker-btn flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-gold px-3 text-base font-black text-coal"
                    >
                      <ChefHat className="h-5 w-5" aria-hidden="true" /> Start
                    </button>
                  )}
                  {order.kitchenStatus === "preparing" && (
                    <button
                      type="button"
                      onClick={() => void advanceOrder(order, "ready")}
                      className="sticker-btn flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-[#3F7A52] px-3 text-base font-black text-white"
                    >
                      <Bell className="h-5 w-5" aria-hidden="true" /> Ready 
                    </button>
                  )}
                  {order.kitchenStatus === "ready" && (
                    <button
                      type="button"
                      onClick={() => void advanceOrder(order, "served")}
                      className="sticker-btn flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-navy px-3 text-base font-black text-white"
                    >
                      <CheckCheck className="h-5 w-5" aria-hidden="true" /> Served 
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
