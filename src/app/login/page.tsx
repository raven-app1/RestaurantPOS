"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  ChefHat,
  Eye,
  EyeOff,
  Flame,
  KeyRound,
  LayoutGrid,
  ShoppingCart,
  WifiOff,
  X,
} from "lucide-react";
import { BrandMark } from "@/components/ui.tsx";

const FEATURES = [
  { icon: ShoppingCart, title: "Point of sale", text: "Tap dishes, fire the order, done." },
  { icon: ChefHat, title: "Kitchen display", text: "Tickets timed against the ETA." },
  { icon: LayoutGrid, title: "Floor plan", text: "Every table and its tab at a glance." },
  { icon: BarChart3, title: "Reports", text: "Sales, tenders, and top dishes." },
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

  const labelCls = "mb-1.5 block text-sm font-bold text-ink";
  const inputCls =
    "min-h-[54px] w-full rounded-2xl border border-border-subtle bg-surface px-4 pr-12 text-[15px] font-semibold text-ink shadow-[0_1px_2px_rgb(90_40_10/0.05)] placeholder:font-medium placeholder:text-faint transition focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/20";

  return (
    <main className="flex min-h-[100dvh] flex-col lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <section
        aria-label="Ember POS"
        className="relative overflow-hidden bg-navy px-6 py-8 text-ivory sm:px-10 lg:flex lg:flex-col lg:justify-between lg:px-14 lg:py-12"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-primary/40 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 right-0 h-80 w-80 rounded-full bg-gold/20 blur-3xl"
        />
        <div className="relative flex items-center gap-3.5">
          <BrandMark className="h-12 w-12" />
          <div>
            <p className="font-display text-[22px] font-extrabold leading-none tracking-wide">EMBER</p>
            <p className="mt-1.5 text-[11px] font-bold uppercase tracking-[0.24em] text-gold">
              Restaurant POS
            </p>
          </div>
        </div>

        <div className="relative mt-8 lg:mt-0">
          <h2 className="font-display max-w-md text-3xl font-extrabold leading-[1.12] sm:text-4xl lg:text-5xl">
            Fire orders fast.
            <span className="block text-gold">From table to till.</span>
          </h2>
          <p className="mt-4 hidden max-w-md text-[15px] leading-relaxed text-ivory/70 lg:block">
            One system for the counter, the kitchen rail, and the floor.
            Built for the rush, calm the rest of the time.
          </p>

          <ul className="mt-8 hidden space-y-2 lg:block">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <li key={f.title} className="flex items-center gap-4 rounded-3xl border border-[#FFFFFF]/10 bg-[#FFFFFF]/[0.04] px-4 py-3.5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-white" aria-hidden="true">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="font-display block text-base font-bold">{f.title}</span>
                    <span className="block text-[13px] font-medium text-ivory/60">{f.text}</span>
                  </span>
                </li>
              );
            })}
          </ul>

          <p className="mt-6 hidden items-center gap-2 text-[12px] font-bold text-ivory/50 lg:flex">
            <WifiOff className="h-4 w-4 text-gold" aria-hidden="true" />
            Offline-ready. Drafts and queued orders stay on this device.
          </p>
        </div>
      </section>

      {/* Form side */}
      <section aria-label="Sign in" className="flex flex-1 items-center justify-center px-6 py-10 sm:px-10">
        <div className="pop-in w-full max-w-sm">
          <div className="mb-7">
            <span className="mb-4 flex h-[52px] w-[52px] items-center justify-center rounded-3xl border border-border-subtle bg-sand text-primary" aria-hidden="true">
              {mustChange ? <KeyRound className="h-6 w-6" /> : <Flame className="h-6 w-6" />}
            </span>
            <h1 className="font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink">
              {mustChange ? "Set a new password" : "Welcome back"}
            </h1>
            <p className="mt-1.5 text-sm font-semibold text-muted">
              {mustChange
                ? "Your temporary password served its purpose. Choose a new one, at least eight characters."
                : "Sign in to start service."}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-center gap-2 rounded-2xl border border-[#F3C6AE] bg-[#FDEEE4] px-4 py-3 text-sm font-bold text-primary"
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
                    className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-muted transition hover:text-ink"
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-full bg-primary px-4 text-base font-extrabold text-white shadow-[0_14px_28px_-12px_rgb(188_74_31/0.7)] transition hover:brightness-105 active:scale-[0.98] disabled:opacity-60"
              >
                {busy ? (
                  "Signing in..."
                ) : (
                  <>
                    Sign in
                    <ArrowRight className="h-5 w-5" aria-hidden="true" />
                  </>
                )}
              </button>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => setForgotOpen(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 text-[13px] font-bold text-muted underline decoration-primary/60 underline-offset-4 transition hover:text-ink"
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
                    className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-muted transition hover:text-ink"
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
                className="flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-full bg-primary px-4 text-base font-extrabold text-white shadow-[0_14px_28px_-12px_rgb(188_74_31/0.7)] transition hover:brightness-105 active:scale-[0.98] disabled:opacity-60"
              >
                {busy ? (
                  "Saving..."
                ) : (
                  <>
                    Save and continue
                    <ArrowRight className="h-5 w-5" aria-hidden="true" />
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy/70 p-4 backdrop-blur-[2px]"
        >
          <div className="sticker-card pop-in w-full max-w-sm p-6">
            <div className="flex items-start justify-between gap-2">
              <h2 id="forgot-title" className="font-display flex items-center gap-2 text-xl font-extrabold text-ink">
                <KeyRound className="h-5 w-5 text-primary" aria-hidden="true" />
                Locked out?
              </h2>
              <button
                ref={dialogCloseRef}
                type="button"
                aria-label="Close dialog"
                onClick={() => setForgotOpen(false)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-2xl border border-border-subtle bg-surface text-muted transition hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Self-service reset is not available in this version. Your manager
              or administrator can issue a single-use temporary password from
              Settings.
            </p>
            <button
              type="button"
              onClick={() => setForgotOpen(false)}
              className="mt-5 min-h-[50px] w-full rounded-full bg-primary px-4 text-sm font-extrabold text-white transition hover:brightness-105 active:scale-[0.98]"
            >
              Understood
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
