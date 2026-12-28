"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  ChefHat,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  ShoppingCart,
  UtensilsCrossed,
  WifiOff,
  X,
} from "lucide-react";

const FEATURES = [
  { icon: ShoppingCart, title: "Point of sale", text: "Orders in seconds, gracefully." },
  { icon: ChefHat, title: "Kitchen display", text: "Tickets, timed to perfection." },
  { icon: LayoutGrid, title: "Floor plan", text: "Every table, at a glance." },
  { icon: BarChart3, title: "Reporting", text: "Service, measured beautifully." },
];

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [mustChange, setMustChange] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [forgotOpen, setForgotOpen] = useState(false);
  const dialogCloseRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!forgotOpen) return;
    dialogCloseRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setForgotOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [forgotOpen]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = (await res.json()) as {
        error?: string;
        user?: { role: string; forcePasswordChange: boolean };
      };
      if (!res.ok) {
        setError(data.error ?? "Sign in failed");
        return;
      }
      if (data.user?.forcePasswordChange) {
        setCurrentPassword(password);
        setMustChange(true);
        return;
      }
      router.replace(data.user?.role === "kitchen" ? "/kds" : "/pos");
      router.refresh();
    } catch {
      setError("Network error. Check connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not update password");
        return;
      }
      router.replace("/pos");
      router.refresh();
    } catch {
      setError("Network error while updating password.");
    } finally {
      setBusy(false);
    }
  }

  const labelCls =
    "mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.16em] text-[#78716C]";
  const inputCls =
    "min-h-[52px] w-full rounded-xl border border-[#DDD3BE] bg-[#FFFFFF] px-4 pr-12 text-[15px] font-medium text-[#1C1917] placeholder:text-[#A8A29E] transition focus:border-[#B08D57] focus:outline-none focus:ring-2 focus:ring-[#B08D57]/25";

  return (
    <main className="flex min-h-[100dvh] flex-col lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <section
        aria-label="RestaurantPOS"
        className="relative overflow-hidden bg-[#17130E] px-6 py-8 text-[#FAF7F2] sm:px-10 lg:flex lg:flex-col lg:justify-between lg:px-14 lg:py-12"
      >
        <div className="relative flex items-center gap-3.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={44} height={44} className="rounded-lg" />
          <div>
            <p className="font-display text-xl font-semibold leading-none tracking-wide">
              Restro<span className="text-[#B08D57]">POS</span>
            </p>
            <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.24em] text-[#A8A29E]">
              Fine dining, orchestrated
            </p>
          </div>
        </div>

        <div className="relative mt-10 lg:mt-0">
          <span className="mb-4 block h-px w-12 bg-[#B08D57]" aria-hidden="true" />
          <h2 className="font-display max-w-md text-4xl font-medium leading-[1.15] sm:text-5xl">
            Service, perfected.
          </h2>
          <p className="mt-4 hidden max-w-md text-[15px] leading-relaxed text-[#CFC8B8] lg:block">
            From the first greeting to the final course — one quiet system
            keeping the entire floor in perfect rhythm.
          </p>

          <ul className="mt-8 hidden divide-y divide-[#FFFFFF]/10 border-y border-[#FFFFFF]/10 lg:block">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <li key={f.title} className="flex items-center gap-4 py-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#B08D57]/40" aria-hidden="true">
                    <Icon className="h-[18px] w-[18px] text-[#B08D57]" />
                  </span>
                  <span>
                    <span className="font-display block text-base font-semibold">{f.title}</span>
                    <span className="block text-[13px] text-[#A8A29E]">{f.text}</span>
                  </span>
                </li>
              );
            })}
          </ul>

          <p className="mt-6 hidden items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#A8A29E] lg:flex">
            <WifiOff className="h-3.5 w-3.5 text-[#B08D57]" aria-hidden="true" />
            Offline-ready · drafts preserved
          </p>
        </div>
      </section>

      {/* Form side */}
      <section aria-label="Sign in" className="flex flex-1 items-center justify-center px-6 py-10 sm:px-10">
        <div className="pop-in w-full max-w-sm">
          <div className="mb-7">
            <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-[#E9E2D4] bg-[#FFFFFF]" aria-hidden="true">
              {mustChange ? (
                <KeyRound className="h-5 w-5 text-[#B08D57]" />
              ) : (
                <UtensilsCrossed className="h-5 w-5 text-[#B08D57]" />
              )}
            </span>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1C1917]">
              {mustChange ? "A new key, please" : "Welcome back"}
            </h1>
            <p className="mt-1.5 text-sm font-medium text-[#78716C]">
              {mustChange
                ? "Your temporary password served its purpose. Choose a new one, at least eight characters."
                : "Sign in to begin service."}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm font-medium text-[#991B1B]"
            >
              {error}
            </div>
          )}

          {!mustChange ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="username" className={labelCls}>
                  Username
                </label>
                <input
                  id="username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. alexandra"
                  className={inputCls}
                />
              </div>

              <div>
                <label htmlFor="password" className={labelCls}>
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Your password"
                    className={inputCls}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-[#78716C] transition hover:text-[#1C1917]"
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-full bg-[#17130E] px-4 text-sm font-semibold uppercase tracking-[0.14em] text-[#FAF7F2] transition hover:bg-[#2A241C] disabled:opacity-60"
              >
                {busy ? (
                  "Signing in…"
                ) : (
                  <>
                    Sign in
                    <ArrowRight className="h-4 w-4 text-[#B08D57]" aria-hidden="true" />
                  </>
                )}
              </button>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => setForgotOpen(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 text-[13px] font-semibold text-[#78716C] underline decoration-[#B08D57] underline-offset-4 transition hover:text-[#1C1917]"
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  Forgot your password?
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label htmlFor="new-password" className={labelCls}>
                  New password
                </label>
                <div className="relative">
                  <input
                    id="new-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className={inputCls}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-[#78716C] transition hover:text-[#1C1917]"
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="confirm-password" className={labelCls}>
                  Confirm password
                </label>
                <input
                  id="confirm-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={inputCls}
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-full bg-[#17130E] px-4 text-sm font-semibold uppercase tracking-[0.14em] text-[#FAF7F2] transition hover:bg-[#2A241C] disabled:opacity-60"
              >
                {busy ? (
                  "Saving…"
                ) : (
                  <>
                    Save &amp; continue
                    <ArrowRight className="h-4 w-4 text-[#B08D57]" aria-hidden="true" />
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </section>

      {forgotOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="forgot-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#17130E]/60 p-4 backdrop-blur-[2px]"
        >
          <div className="sticker-card pop-in w-full max-w-sm p-6">
            <div className="flex items-start justify-between gap-2">
              <h2 id="forgot-title" className="font-display flex items-center gap-2 text-xl font-semibold text-[#1C1917]">
                <KeyRound className="h-5 w-5 text-[#B08D57]" aria-hidden="true" />
                Locked out?
              </h2>
              <button
                ref={dialogCloseRef}
                type="button"
                aria-label="Close dialog"
                onClick={() => setForgotOpen(false)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full border border-[#E9E2D4] bg-[#FFFFFF] text-[#78716C] transition hover:text-[#1C1917]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#78716C]">
              Self-service reset is not available in this version. Your manager
              or administrator can issue a single-use temporary password from
              Settings.
            </p>
            <button
              type="button"
              onClick={() => setForgotOpen(false)}
              className="mt-5 min-h-[48px] w-full rounded-full bg-[#17130E] px-4 text-sm font-semibold uppercase tracking-[0.12em] text-[#FAF7F2] transition hover:bg-[#2A241C]"
            >
              Understood
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
