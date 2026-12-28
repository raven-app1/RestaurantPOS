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
  Moon,
  Package,
  RefreshCw,
  Settings,
  ShoppingCart,
  Sun,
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

  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    const current = document.documentElement.dataset.theme;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync from pre-paint theme script
    if (current === "dark" || current === "light") setTheme(current);
  }, []);
  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem("pos-theme", next);
      } catch {
        // storage unavailable (private mode) — theme still applies for the session
      }
      return next;
    });
  }, []);
  const themeButton = (darkHero: boolean) => (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
      aria-pressed={theme === "dark"}
      title={theme === "dark" ? "Light theme" : "Dark theme"}
      className={`flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full transition ${
        darkHero
          ? "border border-[#FFFFFF]/15 text-faint hover:bg-[#FFFFFF]/[0.06] hover:text-canvas"
          : "border border-border-subtle bg-surface text-ink"
      }`}
    >
      {theme === "dark" ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
    </button>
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

  const statusLine = (
    <span
      className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-faint"
      title={`${statusMeta.label}${outboxCount > 0 ? ` (${outboxCount} queued)` : ""}`}
      aria-live="polite"
    >
      <span
        className="inline-block h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: statusMeta.dotHex }}
      />
      {statusMeta.label}
      {outboxCount > 0 && (
        <span className="rounded-full bg-gold px-1.5 py-px text-[10px] font-bold tracking-normal text-navy">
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
        {/* Desktop sidebar */}
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-navy text-ivory md:flex">
          <div className="px-6 pb-6 pt-7">
            <Link href="/pos" aria-label={settings.name} className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icon.svg" alt="" width={40} height={40} className="rounded-lg" />
              <span className="min-w-0">
                <span className="font-display block truncate text-lg font-semibold leading-tight tracking-wide">
                  {settings.name}
                </span>
                <span className="mt-1 block h-px w-8 bg-gold" aria-hidden="true" />
              </span>
            </Link>
          </div>

          <p className="px-6 pb-2 text-[10px] font-semibold uppercase tracking-[0.24em] text-gold">
            Service
          </p>
          <nav aria-label="Primary" className="flex-1 space-y-0.5 overflow-y-auto px-3">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex min-h-[44px] items-center gap-3 rounded-lg px-3.5 text-sm transition ${
                    active
                      ? "bg-[#FFFFFF]/[0.06] font-semibold text-canvas"
                      : "font-medium text-faint hover:bg-[#FFFFFF]/[0.04] hover:text-canvas"
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full bg-gold" aria-hidden="true" />
                  )}
                  <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-gold" : ""}`} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center justify-between border-t border-[#FFFFFF]/10 px-6 py-4">
            {statusLine}
            {themeButton(true)}
          </div>

          <div className="flex items-center gap-3 border-t border-[#FFFFFF]/10 px-6 py-5">
            <span
              className="font-display flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold/50 text-sm font-semibold text-gold"
              title={`${user.name} (${user.role})`}
            >
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-display truncate text-sm font-semibold">{user.name}</div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-faint">
                {user.role}
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign out"
              title="Sign out"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-faint transition hover:bg-[#FFFFFF]/[0.06] hover:text-canvas"
            >
              <LogOut className="h-[18px] w-[18px]" />
            </button>
          </div>
        </aside>

        {/* Mobile header */}
        <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-border-subtle bg-canvas/90 px-4 backdrop-blur md:hidden">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setDrawerOpen(true)}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full border border-border-subtle bg-surface text-ink"
            >
              <MenuIcon className="h-5 w-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.svg" alt="" width={30} height={30} className="rounded-md" />
            <span className="font-display text-lg font-semibold text-ink">{currentTitle}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="[&>span]:text-muted">{statusLine}</span>
            {themeButton(false)}
          </div>
        </header>

        {/* Mobile drawer */}
        {drawerOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-navy/60 backdrop-blur-[2px]"
              onClick={() => setDrawerOpen(false)}
            />
            <nav
              aria-label="Mobile navigation"
              className="pop-in relative z-10 flex w-72 flex-col bg-navy p-6 text-ivory"
            >
              <div className="mb-6 flex items-center justify-between">
                <span className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icon.svg" alt="" width={36} height={36} className="rounded-lg" />
                  <span className="font-display text-lg font-semibold">{settings.name}</span>
                </span>
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setDrawerOpen(false)}
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full border border-[#FFFFFF]/15 text-faint"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 space-y-0.5 overflow-y-auto">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  const active = pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setDrawerOpen(false)}
                      className={`relative flex min-h-[48px] items-center gap-3 rounded-lg px-3.5 text-sm ${
                        active
                          ? "bg-[#FFFFFF]/[0.06] font-semibold text-canvas"
                          : "font-medium text-faint"
                      }`}
                    >
                      {active && (
                        <span className="absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full bg-gold" aria-hidden="true" />
                      )}
                      <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-gold" : ""}`} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
              <div className="mt-4 border-t border-[#FFFFFF]/10 pt-4">
                <p className="mb-3 px-1 text-xs font-medium text-faint">
                  {user.name} · <span className="uppercase tracking-[0.14em]">{user.role}</span>
                </p>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex min-h-[48px] w-full items-center gap-3 rounded-lg border border-[#FFFFFF]/15 px-3.5 text-sm font-semibold text-canvas"
                >
                  <LogOut className="h-[18px] w-[18px] text-gold" />
                  <span>Sign out</span>
                </button>
              </div>
            </nav>
          </div>
        )}

        {/* Main content */}
        <div className="flex min-w-0 flex-1 flex-col pb-[72px] md:pb-0">
          {waitingWorker && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-between gap-3 border-b border-border-subtle bg-neutral-btn px-4 py-2 text-sm font-medium text-ink"
            >
              <span className="flex items-center gap-2">
                <RefreshCw className="h-4 w-4 text-gold" />
                An update is ready. Drafts and the offline queue are preserved.
              </span>
              <button
                type="button"
                onClick={() => waitingWorker.postMessage({ type: "SKIP_WAITING" })}
                className="min-h-[36px] shrink-0 rounded-full bg-navy px-4 text-xs font-semibold uppercase tracking-[0.1em] text-ivory"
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
          style={{ paddingBottom: "max(6px, env(safe-area-inset-bottom))" }}
          className="fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-border-subtle bg-surface/95 px-1.5 py-1.5 backdrop-blur md:hidden"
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
                className={`flex min-h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg ${
                  active ? "text-ink" : "text-faint"
                }`}
              >
                <span className={`h-1 w-1 rounded-full ${active ? "bg-gold" : "bg-transparent"}`} aria-hidden="true" />
                <Icon className={`h-5 w-5 ${active ? "text-gold" : ""}`} />
                <span className={`text-[10px] ${active ? "font-semibold" : "font-medium"}`}>{item.short}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </SyncContext.Provider>
  );
}
