"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  ChefHat,
  ClipboardList,
  LayoutGrid,
  LogOut,
  Menu as MenuIcon,
  Package,
  RefreshCw,
  Settings,
  ShoppingCart,
  UtensilsCrossed,
  X,
} from "lucide-react";
import type { Capability } from "@/lib/auth.ts";
import { listOutbox, replayOutbox } from "@/lib/offline-queue.ts";
import { ONLINE_STATUS_STYLE, type OnlineState } from "@/lib/status.ts";

export interface ClientUser {
  id: string;
  username: string;
  name: string;
  role: string;
  capabilities: Capability[];
}

export interface ClientSettings {
  name: string;
  currency: string;
  taxBps: number;
  taxInclusive: boolean;
  discountBeforeTax: boolean;
  serviceChargeBps: number;
  timezone: string;
  allowNegativeStock: boolean;
  receiptFooter: string;
}

interface SyncContextValue {
  user: ClientUser;
  settings: ClientSettings;
  onlineState: OnlineState;
  outboxCount: number;
  ordersRev: number;
  menuRev: number;
  inventoryRev: number;
  triggerSync: () => Promise<void>;
  refreshOutboxCount: () => Promise<void>;
  hasCap: (cap: Capability) => boolean;
}

const SyncContext = createContext<SyncContextValue | null>(null);

export function useAppContext(): SyncContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error("useAppContext must be used inside Shell");
  return ctx;
}

interface NavItem {
  href: string;
  label: string;
  short: string;
  icon: React.ComponentType<{ className?: string }>;
  cap?: Capability;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/pos", label: "POS", short: "POS", icon: ShoppingCart, cap: "orders:create" },
  { href: "/orders", label: "Orders", short: "Orders", icon: ClipboardList },
  { href: "/tables", label: "Tables", short: "Tables", icon: LayoutGrid },
  { href: "/kds", label: "Kitchen", short: "Kitchen", icon: ChefHat, cap: "kds:update" },
  { href: "/menu", label: "Menu", short: "Menu", icon: UtensilsCrossed, cap: "menu:write" },
  { href: "/inventory", label: "Inventory", short: "Stock", icon: Package, cap: "inventory:adjust" },
  { href: "/reports", label: "Reports", short: "Reports", icon: BarChart3, cap: "reports:read" },
  { href: "/settings", label: "Settings", short: "Settings", icon: Settings, cap: "settings:write" },
];

export function Shell({
  user,
  settings,
  children,
}: {
  user: ClientUser;
  settings: ClientSettings;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [onlineState, setOnlineState] = useState<OnlineState>("online");
  const [outboxCount, setOutboxCount] = useState(0);
  const [revs, setRevs] = useState({ orders: 0, menu: 0, inventory: 0 });
  const etagRef = useRef<string | null>(null);
  const revsRef = useRef(revs);
  useEffect(() => {
    revsRef.current = revs;
  }, [revs]);

  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const refreshingRef = useRef(false);

  const hasCap = useCallback(
    (cap: Capability) => user.capabilities.includes(cap),
    [user.capabilities]
  );

  const refreshOutboxCount = useCallback(async () => {
    const items = await listOutbox();
    setOutboxCount(items.length);
  }, []);

  const triggerSync = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setOnlineState("offline");
      await refreshOutboxCount();
      return;
    }

    const pending = await listOutbox();
    setOutboxCount(pending.length);
    if (pending.length > 0) {
      setOnlineState("syncing");
      const replay = await replayOutbox();
      setOutboxCount(replay.remaining);
      if (replay.remaining > 0 && !navigator.onLine) {
        setOnlineState("offline");
        return;
      }
    }

    try {
      const headers: Record<string, string> = {};
      if (etagRef.current) headers["If-None-Match"] = etagRef.current;
      const params = new URLSearchParams({
        ordersRev: String(revsRef.current.orders),
        menuRev: String(revsRef.current.menu),
        inventoryRev: String(revsRef.current.inventory),
      });
      const res = await fetch(`/api/sync?${params.toString()}`, {
        headers,
        cache: "no-store",
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (res.status === 304) {
        setOnlineState(pending.length > 0 ? "syncing" : "online");
        const remaining = (await listOutbox()).length;
        setOnlineState(remaining > 0 ? "syncing" : "online");
        return;
      }
      if (res.ok) {
        const nextEtag = res.headers.get("etag");
        if (nextEtag) etagRef.current = nextEtag;
        const data = (await res.json()) as {
          ordersRev: number;
          menuRev: number;
          inventoryRev: number;
        };
        setRevs({
          orders: data.ordersRev,
          menu: data.menuRev,
          inventory: data.inventoryRev,
        });
        const remaining = (await listOutbox()).length;
        setOutboxCount(remaining);
        setOnlineState(remaining > 0 ? "syncing" : "online");
      }
    } catch {
      setOnlineState("offline");
    }
  }, [refreshOutboxCount, router]);

  // Adaptive polling: 10s on KDS, 30s on POS/floor, +/-15% jitter, paused when document.hidden.
  useEffect(() => {
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const baseMs = pathname.startsWith("/kds") ? 10_000 : 30_000;

    const scheduleNext = () => {
      if (cancelled || document.hidden) return;
      const jitter = 0.85 + Math.random() * 0.3;
      timerId = setTimeout(async () => {
        await triggerSync();
        scheduleNext();
      }, Math.round(baseMs * jitter));
    };

    const handleVisibility = () => {
      if (timerId) clearTimeout(timerId);
      if (!document.hidden) {
        void triggerSync();
        scheduleNext();
      }
    };
    const handleOnline = () => {
      void triggerSync();
    };
    const handleOffline = () => {
      setOnlineState("offline");
    };

    const startId = setTimeout(() => {
      void triggerSync();
      scheduleNext();
    }, 0);

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleOnline);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      cancelled = true;
      clearTimeout(startId);
      if (timerId) clearTimeout(timerId);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleOnline);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [pathname, triggerSync]);

  // Register versioned service worker without forcing mid-cart reloads.
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        if (reg.waiting) setWaitingWorker(reg.waiting);
        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              setWaitingWorker(installing);
            }
          });
        });
      })
      .catch(() => undefined);

    const onControllerChange = () => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
    router.refresh();
  }

  const visibleNav = NAV_ITEMS.filter((item) => !item.cap || hasCap(item.cap));
  const statusMeta = ONLINE_STATUS_STYLE[onlineState];
  const currentTitle =
    visibleNav.find((n) => pathname.startsWith(n.href))?.label ?? settings.name;
  const initials = user.name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const statusBadge = (
    <span
      className="sticker-badge inline-flex items-center gap-1.5 bg-[#FFFFFF] px-2 py-1 text-[11px] font-extrabold text-[#26221F]"
      title={`${statusMeta.label}${outboxCount > 0 ? ` (${outboxCount} queued)` : ""}`}
      aria-live="polite"
    >
      <span
        className="inline-block h-2.5 w-2.5 rounded-full border border-[#26221F]"
        style={{ backgroundColor: statusMeta.dotHex }}
      />
      {onlineState === "offline" ? "📴" : onlineState === "syncing" ? "🔄" : "🟢"}
      {outboxCount > 0 && (
        <span className="rounded-full bg-[#E8501E] px-1.5 text-[10px] font-black text-[#FFFFFF]">
          {outboxCount}
        </span>
      )}
    </span>
  );

  return (
    <SyncContext.Provider
      value={{
        user,
        settings,
        onlineState,
        outboxCount,
        ordersRev: revs.orders,
        menuRev: revs.menu,
        inventoryRev: revs.inventory,
        triggerSync,
        refreshOutboxCount,
        hasCap,
      }}
    >
      <div className="flex min-h-[100dvh] flex-col md:flex-row">
        {/* Desktop icon rail */}
        <aside className="sticky top-0 hidden h-screen w-[92px] shrink-0 flex-col items-center bg-[#26221F] py-4 text-[#FFFFFF] md:flex">
          <Link href="/pos" aria-label={settings.name} title={settings.name} className="wiggle-hover mb-1 block -rotate-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.svg" alt="" width={52} height={52} className="rounded-2xl" />
          </Link>
          <div className="mb-4 mt-2 scale-90">{statusBadge}</div>

          <nav aria-label="Primary" className="flex flex-1 flex-col items-center gap-1.5 overflow-y-auto">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-label={item.label}
                  aria-current={active ? "page" : undefined}
                  title={item.label}
                  className={`flex min-h-[56px] w-16 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 transition ${
                    active
                      ? "-rotate-2 border-[#26221F] bg-[#FFC531] text-[#26221F] shadow-[3px_3px_0_#E8501E]"
                      : "border-transparent text-[#E7DCCB] hover:bg-[#FFFFFF]/10 hover:text-[#FFFFFF]"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  <span className="text-[9px] font-extrabold uppercase tracking-wide">{item.short}</span>
                </Link>
              );
            })}
          </nav>

          <div className="mt-2 flex flex-col items-center gap-2">
            <span
              className="sticker-badge flex h-10 w-10 items-center justify-center bg-[#E8501E] text-sm font-black text-[#FFFFFF]"
              title={`${user.name} (${user.role})`}
            >
              {initials}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign out"
              title="Sign out"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#E7DCCB] hover:bg-[#FFFFFF]/10 hover:text-[#FFFFFF]"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </aside>

        {/* Mobile header */}
        <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b-[3px] border-[#26221F] bg-[#FFF6E9] px-3 md:hidden">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setDrawerOpen(true)}
              className="sticker-btn flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-[#FFC531] text-[#26221F]"
            >
              <MenuIcon className="h-5 w-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.svg" alt="" width={34} height={34} className="hidden rounded-lg sm:block" />
            <span className="text-base font-black text-[#26221F]">{currentTitle}</span>
          </div>
          {statusBadge}
        </header>

        {/* Mobile drawer */}
        {drawerOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-[#26221F]/60"
              onClick={() => setDrawerOpen(false)}
            />
            <nav
              aria-label="Mobile navigation"
              className="pop-in relative z-10 flex w-72 flex-col bg-[#26221F] p-4 text-[#FFFFFF]"
            >
              <div className="mb-4 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icon.svg" alt="" width={36} height={36} className="-rotate-3 rounded-xl" />
                  <span className="text-base font-black">{settings.name}</span>
                </span>
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setDrawerOpen(false)}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-[#FFFFFF]/10"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  const active = pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setDrawerOpen(false)}
                      className={`flex min-h-[52px] items-center gap-3 rounded-2xl border-2 px-3 text-sm font-extrabold ${
                        active
                          ? "border-[#26221F] bg-[#FFC531] text-[#26221F]"
                          : "border-transparent text-[#E7DCCB] hover:bg-[#FFFFFF]/10"
                      }`}
                    >
                      <Icon className="h-5 w-5 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="mt-3 flex min-h-[48px] items-center gap-3 rounded-2xl bg-[#FFFFFF]/10 px-3 text-sm font-bold text-[#E7DCCB]"
              >
                <LogOut className="h-5 w-5" />
                <span>
                  {user.name} · {user.role}
                </span>
              </button>
            </nav>
          </div>
        )}

        {/* Main content */}
        <div className="flex min-w-0 flex-1 flex-col pb-20 md:pb-0">
          {waitingWorker && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-between gap-3 border-b-2 border-[#26221F] bg-[#FFC531] px-4 py-2 text-sm font-bold text-[#26221F]"
            >
              <span className="flex items-center gap-2">
                <RefreshCw className="h-4 w-4" />
                ✨ Update ready — drafts stay safe.
              </span>
              <button
                type="button"
                onClick={() => waitingWorker.postMessage({ type: "SKIP_WAITING" })}
                className="sticker-btn min-h-[36px] rounded-full bg-[#E8501E] px-3 text-xs font-black text-[#FFFFFF]"
              >
                Reload
              </button>
            </div>
          )}
          <main className="min-w-0 flex-1">{children}</main>
        </div>

        {/* Mobile bottom tab bar */}
        <nav
          aria-label="Mobile"
          className="no-scrollbar fixed inset-x-0 bottom-0 z-40 flex items-stretch gap-1 overflow-x-auto border-t-[3px] border-[#26221F] bg-[#FFF6E9] px-2 py-2 md:hidden"
        >
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[52px] min-w-[60px] flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 ${
                  active
                    ? "-rotate-1 border-[#26221F] bg-[#FFC531] text-[#26221F] shadow-[2px_2px_0_#26221F]"
                    : "border-transparent text-[#77675A]"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[9px] font-extrabold uppercase">{item.short}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </SyncContext.Provider>
  );
}
