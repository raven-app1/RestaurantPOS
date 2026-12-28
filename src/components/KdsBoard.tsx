"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BellOff, Clock, RefreshCw } from "lucide-react";
import { useAppContext } from "@/components/Shell.tsx";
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
        <div>
          <h1 className="text-xl font-bold text-[#0F172A]">Kitchen Display</h1>
          <p className="text-xs text-[#64748B]">
            Adaptive 10s sync • Canonical status badges
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-0.5">
            <button
              type="button"
              onClick={() => setFilter("active")}
              className={`min-h-[38px] rounded-md px-3 text-xs font-semibold ${
                filter === "active"
                  ? "bg-[#2563EB] text-[#FFFFFF]"
                  : "text-[#64748B]"
              }`}
            >
              Active
            </button>
            <button
              type="button"
              onClick={() => setFilter("held")}
              className={`min-h-[38px] rounded-md px-3 text-xs font-semibold ${
                filter === "held"
                  ? "bg-[#F97316] text-[#FFFFFF]"
                  : "text-[#64748B]"
              }`}
            >
              Held
            </button>
          </div>
          <button
            type="button"
            aria-label={muted ? "Unmute chime" : "Mute chime"}
            onClick={() => setMuted((m) => !m)}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] text-[#0F172A]"
          >
            {muted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
          </button>
          <button
            type="button"
            aria-label="Refresh kitchen tickets"
            onClick={() => void loadOrders()}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] text-[#0F172A]"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-[#E5E7EB] bg-[#FEF3C7] px-3 py-2 text-sm text-[#92400E]"
        >
          {notice}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-8 text-center text-sm text-[#64748B]">
          Loading tickets...
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-8 text-center text-sm text-[#64748B]">
          No {filter === "held" ? "held" : "active"} kitchen tickets.
        </div>
      ) : (
        <div
          aria-live="polite"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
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
            const badge = isOverdue
              ? STATUS_STYLE.overdue
              : STATUS_STYLE[order.kitchenStatus];
            const statusChip = STATUS_STYLE[order.kitchenStatus];

            return (
              <article
                key={order.id}
                className="flex flex-col justify-between rounded-xl border-2 bg-[#FFFFFF] p-4 shadow-sm"
                style={{ borderColor: isOverdue ? "#EF4444" : "#E5E7EB" }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-base font-bold text-[#0F172A]">
                          #{order.orderNumber}
                        </span>
                        <span className="text-sm font-medium text-[#64748B]">
                          {order.tableCode ?? order.type.replace("_", " ")}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 text-xs text-[#64748B]">
                        <Clock className="h-3.5 w-3.5" />
                        <span
                          className={isOverdue ? "font-semibold text-[#991B1B]" : ""}
                        >
                          {elapsedMin}m / {order.prepEtaMinutes}m ETA
                        </span>
                      </div>
                    </div>
                    <span
                      className="rounded-full px-2.5 py-1 text-xs font-bold"
                      style={{
                        backgroundColor: badge.bgHex,
                        color: badge.textHex,
                      }}
                    >
                      {isOverdue ? "Overdue" : statusChip.label}
                    </span>
                  </div>

                  <ul className="mt-3 space-y-1.5 border-t border-[#E5E7EB] pt-3 text-sm text-[#0F172A]">
                    {order.items.map((item, idx) => (
                      <li key={idx} className="flex flex-col">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">
                            {item.qty}x {item.name}
                          </span>
                          {item.kitchenBatch > 1 && (
                            <span className="rounded bg-[#DBEAFE] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8]">
                              Batch {item.kitchenBatch}
                            </span>
                          )}
                        </div>
                        {item.modifiers.length > 0 && (
                          <span className="text-xs text-[#64748B]">
                            {item.modifiers.map((m) => m.name).join(", ")}
                          </span>
                        )}
                        {item.note && (
                          <span className="text-xs font-medium text-[#9A3412]">
                            Note: {item.note}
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
                      className="min-h-[44px] flex-1 rounded-lg bg-[#2563EB] px-3 text-sm font-semibold text-[#FFFFFF]"
                    >
                      Fire to Kitchen
                    </button>
                  )}
                  {order.kitchenStatus === "new" && (
                    <button
                      type="button"
                      onClick={() => void advanceOrder(order, "preparing")}
                      className="min-h-[44px] flex-1 rounded-lg bg-[#F59E0B] px-3 text-sm font-semibold text-[#0F172A]"
                    >
                      Start Preparing
                    </button>
                  )}
                  {order.kitchenStatus === "preparing" && (
                    <button
                      type="button"
                      onClick={() => void advanceOrder(order, "ready")}
                      className="min-h-[44px] flex-1 rounded-lg bg-[#22C55E] px-3 text-sm font-semibold text-[#FFFFFF]"
                    >
                      Mark Ready
                    </button>
                  )}
                  {order.kitchenStatus === "ready" && (
                    <button
                      type="button"
                      onClick={() => void advanceOrder(order, "served")}
                      className="min-h-[44px] flex-1 rounded-lg bg-[#111C33] px-3 text-sm font-semibold text-[#FFFFFF]"
                    >
                      Mark Served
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
