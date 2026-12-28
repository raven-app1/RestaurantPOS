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
  ClipboardList,
  CookingPot,
  LayoutGrid,
  LogOut,
  Menu as MenuIcon,
  Package,
  RefreshCw,
  Settings,
  ShoppingCart,
  UtensilsCrossed,
  Wifi,
  WifiOff,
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
  icon: React.ComponentType<{ className?: string }>;
  cap?: Capability;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/pos", label: "POS", icon: ShoppingCart, cap: "orders:create" },
  { href: "/orders", label: "Orders", icon: ClipboardList },
  { href: "/tables", label: "Tables", icon: LayoutGrid },
  { href: "/kds", label: "Kitchen", icon: CookingPot, cap: "kds:update" },
  { href: "/menu", label: "Menu", icon: UtensilsCrossed, cap: "menu:write" },
  { href: "/inventory", label: "Inventory", icon: Package, cap: "inventory:adjust" },
  { href: "/reports", label: "Reports", icon: BarChart3, cap: "reports:read" },
  { href: "/settings", label: "Settings", icon: Settings, cap: "settings:write" },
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
      <div className="flex min-h-screen flex-col md:flex-row">
        {/* Desktop Sidebar */}
        <aside className="hidden w-56 shrink-0 flex-col bg-[#111C33] text-[#FFFFFF] md:flex">
          <div className="flex items-center gap-3 px-4 py-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.svg" alt="" width={36} height={36} className="rounded-lg" />
            <div className="min-w-0">
              <div className="truncate text-base font-bold leading-tight">
                {settings.name}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#CBD5E1]">
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: statusMeta.dotHex }}
                />
                <span>
                  {statusMeta.label}
                  {outboxCount > 0 ? ` (${outboxCount})` : ""}
                </span>
              </div>
            </div>
          </div>

          <nav aria-label="Primary" className="flex-1 space-y-1 px-2 py-2">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm font-medium transition ${
                    active
                      ? "bg-[#2563EB] text-[#FFFFFF]"
                      : "text-[#CBD5E1] hover:bg-[#FFFFFF]/10 hover:text-[#FFFFFF]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-[#FFFFFF]/10 p-3">
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{user.name}</div>
                <div className="text-xs capitalize text-[#94A3B8]">{user.role}</div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Sign out"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#CBD5E1] hover:bg-[#FFFFFF]/10 hover:text-[#FFFFFF]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile Header */}
        <header className="flex h-14 items-center justify-between bg-[#111C33] px-3 text-[#FFFFFF] md:hidden">
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setDrawerOpen(true)}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg hover:bg-[#FFFFFF]/10"
          >
            <MenuIcon className="h-5 w-5" />
          </button>
          <span className="text-base font-semibold">{currentTitle}</span>
          <div
            className="flex min-h-[44px] items-center gap-1.5 px-2 text-xs"
            aria-live="polite"
            title={statusMeta.label}
          >
            {onlineState === "offline" ? (
              <WifiOff className="h-4 w-4 text-[#EF4444]" />
            ) : (
              <Wifi className="h-4 w-4" style={{ color: statusMeta.dotHex }} />
            )}
            {outboxCount > 0 && (
              <span className="rounded bg-[#F59E0B] px-1.5 py-0.5 font-semibold text-[#0F172A]">
                {outboxCount}
              </span>
            )}
          </div>
        </header>

        {/* Mobile Drawer */}
        {drawerOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-[#0F172A]/60"
              onClick={() => setDrawerOpen(false)}
            />
            <nav
              aria-label="Mobile navigation"
              className="relative z-10 flex w-64 flex-col bg-[#111C33] p-3 text-[#FFFFFF]"
            >
              <div className="mb-3 flex items-center justify-between px-1">
                <span className="text-base font-bold">{settings.name}</span>
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setDrawerOpen(false)}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg hover:bg-[#FFFFFF]/10"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 space-y-1">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  const active = pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setDrawerOpen(false)}
                      className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm font-medium ${
                        active
                          ? "bg-[#2563EB] text-[#FFFFFF]"
                          : "text-[#CBD5E1] hover:bg-[#FFFFFF]/10"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm text-[#CBD5E1] hover:bg-[#FFFFFF]/10"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign out ({user.username})</span>
              </button>
            </nav>
          </div>
        )}

        {/* Main Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          {waitingWorker && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] bg-[#DBEAFE] px-4 py-2 text-sm text-[#1D4ED8]"
            >
              <span className="flex items-center gap-2 font-medium">
                <RefreshCw className="h-4 w-4" />
                Update ready. Drafts and offline queue will be preserved.
              </span>
              <button
                type="button"
                onClick={() => waitingWorker.postMessage({ type: "SKIP_WAITING" })}
                className="min-h-[36px] rounded-md bg-[#2563EB] px-3 text-xs font-semibold text-[#FFFFFF]"
              >
                Reload
              </button>
            </div>
          )}
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </div>
    </SyncContext.Provider>
  );
}
