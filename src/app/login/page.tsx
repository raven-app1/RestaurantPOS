"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChefHat,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  Lock,
  Package,
  ShoppingCart,
  User,
  X,
} from "lucide-react";

const COLLAGE: Array<{ emoji: string; bg: string; cls: string }> = [
  { emoji: "🍔", bg: "#FFC531", cls: "-rotate-3" },
  { emoji: "🍕", bg: "#E8501E", cls: "rotate-2 translate-y-2" },
  { emoji: "🍜", bg: "#DBEAFE", cls: "rotate-3" },
  { emoji: "🥗", bg: "#DCFCE7", cls: "-rotate-2 translate-y-1" },
  { emoji: "🌮", bg: "#FCE7F3", cls: "rotate-2" },
  { emoji: "🍰", bg: "#FEF3C7", cls: "-rotate-3 translate-y-2" },
  { emoji: "☕", bg: "#FFEDCB", cls: "rotate-3" },
  { emoji: "🍦", bg: "#DBEAFE", cls: "-rotate-2" },
];

const PANEL_FEATURES = [
  { icon: ShoppingCart, label: "POS", emoji: "🧾" },
  { icon: ChefHat, label: "Kitchen", emoji: "👨‍🍳" },
  { icon: LayoutGrid, label: "Floor", emoji: "🪑" },
  { icon: Package, label: "Stock", emoji: "📦" },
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

  const fieldCls =
    "min-h-[56px] w-full rounded-full border-2 border-[#26221F] bg-[#FFFFFF] pl-14 pr-12 text-base font-bold text-[#26221F] placeholder:text-[#B49B82] shadow-[3px_3px_0_#26221F]";

  return (
    <main className="flex min-h-[100dvh] flex-col lg:grid lg:grid-cols-2">
      {/* Brand panel */}
      <section
        aria-label="RestaurantPOS"
        className="relative overflow-hidden bg-[#26221F] px-5 py-6 text-[#FFF6E9] sm:px-8 lg:flex lg:flex-col lg:justify-between lg:p-12"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-[#E8501E]/30 blur-2xl"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-14 -left-10 h-52 w-52 rounded-full bg-[#FFC531]/20 blur-2xl"
        />

        <div className="relative flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={48} height={48} className="-rotate-3 rounded-2xl" />
          <div>
            <p className="text-lg font-black leading-none tracking-tight">
              Restro<span className="text-[#FFC531]">POS</span>
            </p>
            <p className="mt-1 text-xs font-bold text-[#E7DCCB]">Good food. Fast hands. 😋</p>
          </div>
          <span className="sticker-badge ml-auto inline-flex rotate-3 items-center gap-1 bg-[#FFC531] px-2.5 py-1 text-[11px] font-black text-[#26221F] lg:hidden">
            🍽️ Est. today
          </span>
        </div>

        {/* Food collage */}
        <div className="relative mx-auto mt-6 grid w-full max-w-md grid-cols-4 gap-3 lg:mt-10" aria-hidden="true">
          {COLLAGE.map((tile, i) => (
            <span
              key={i}
              className={`sticker-tile flex aspect-square items-center justify-center rounded-3xl text-4xl sm:text-5xl ${tile.cls}`}
              style={{ backgroundColor: tile.bg }}
            >
              {tile.emoji}
            </span>
          ))}
        </div>

        <div className="relative mt-6 lg:mt-10">
          <div className="flex flex-wrap gap-2">
            {PANEL_FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <span
                  key={f.label}
                  className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#FFF6E9]/25 bg-[#FFFFFF]/10 px-3 py-1.5 text-xs font-extrabold text-[#FFF6E9]"
                >
                  <span aria-hidden="true">{f.emoji}</span>
                  <Icon className="h-4 w-4 text-[#FFC531]" aria-hidden="true" />
                  {f.label}
                </span>
              );
            })}
            <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#FFC531] bg-[#FFC531] px-3 py-1.5 text-xs font-black text-[#26221F]">
              📴 Offline-ready
            </span>
          </div>
          <p className="mt-4 hidden max-w-sm text-sm font-medium leading-relaxed text-[#E7DCCB] lg:block">
            Orders, kitchen tickets, floor plan and stock — one tap away, even without Wi-Fi. 💪
          </p>
        </div>
      </section>

      {/* Form side */}
      <section aria-label="Sign in" className="flex flex-1 items-center justify-center p-5 sm:p-8">
        <div className="pop-in w-full max-w-sm">
          <div className="mb-5 text-center lg:text-left">
            <span
              className="sticker-badge mb-3 inline-flex h-14 w-14 -rotate-3 items-center justify-center bg-[#FFC531] text-3xl"
              aria-hidden="true"
            >
              {mustChange ? "🔑" : "👋"}
            </span>
            <h1 className="text-3xl font-black tracking-tight text-[#26221F]">
              {mustChange ? "Fresh keys, please" : "Welcome back!"}
            </h1>
            <p className="mt-1 text-sm font-bold text-[#77675A]">
              {mustChange ? "Pick a new password (8+ chars) 🔒" : "Sign in to start serving 🍽️"}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="sticker-badge mb-4 flex items-center gap-2 bg-[#FEE2E2] px-3 py-2 text-sm font-bold text-[#991B1B]"
            >
              ⚠️ {error}
            </div>
          )}

          {!mustChange ? (
            <form onSubmit={handleLogin} className="space-y-3.5">
              <div>
                <label htmlFor="username" className="sr-only">
                  Username
                </label>
                <div className="relative">
                  <span className="absolute left-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#26221F] bg-[#FFC531]" aria-hidden="true">
                    <User className="h-5 w-5 text-[#26221F]" />
                  </span>
                  <input
                    id="username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="👤 Username"
                    className={fieldCls}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="sr-only">
                  Password
                </label>
                <div className="relative">
                  <span className="absolute left-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#26221F] bg-[#E8501E]" aria-hidden="true">
                    <Lock className="h-5 w-5 text-[#FFFFFF]" />
                  </span>
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="🔒 Password"
                    className={fieldCls}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#26221F] bg-[#FFEDCB] text-[#26221F]"
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="sticker-btn flex min-h-[56px] w-full items-center justify-center gap-2 rounded-full bg-[#E8501E] px-4 text-lg font-black text-[#FFFFFF] disabled:opacity-60"
              >
                {busy ? (
                  "⏳ Logging in…"
                ) : (
                  <>
                    🚀 Let&apos;s go
                  </>
                )}
              </button>

              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setForgotOpen(true)}
                  className="sticker-badge inline-flex min-h-[40px] items-center gap-1.5 bg-[#FFFFFF] px-3.5 text-sm font-extrabold text-[#77675A] hover:text-[#26221F]"
                >
                  <KeyRound className="h-4 w-4 text-[#E8501E]" aria-hidden="true" />
                  Forgot? 🔑
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleChangePassword} className="space-y-3.5">
              <div>
                <label htmlFor="new-password" className="mb-1 block text-xs font-black text-[#77675A]">
                  🔒 New password
                </label>
                <div className="relative">
                  <span className="absolute left-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#26221F] bg-[#FFC531]" aria-hidden="true">
                    <Lock className="h-5 w-5 text-[#26221F]" />
                  </span>
                  <input
                    id="new-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className={fieldCls}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#26221F] bg-[#FFEDCB] text-[#26221F]"
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="confirm-password" className="mb-1 block text-xs font-black text-[#77675A]">
                  ✓ Type it again
                </label>
                <input
                  id="confirm-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="min-h-[56px] w-full rounded-full border-2 border-[#26221F] bg-[#FFFFFF] px-4 text-base font-bold shadow-[3px_3px_0_#26221F]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="sticker-btn flex min-h-[56px] w-full items-center justify-center gap-2 rounded-full bg-[#FFC531] px-4 text-lg font-black text-[#26221F] disabled:opacity-60"
              >
                {busy ? "⏳ Saving…" : "✓ Save & go 🚀"}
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#26221F]/60 p-4"
        >
          <div className="sticker-card pop-in w-full max-w-sm p-5">
            <div className="flex items-start justify-between gap-2">
              <h2 id="forgot-title" className="flex items-center gap-2 text-base font-black text-[#26221F]">
                <span aria-hidden="true">🔑</span> Locked out?
              </h2>
              <button
                ref={dialogCloseRef}
                type="button"
                aria-label="Close dialog"
                onClick={() => setForgotOpen(false)}
                className="sticker-btn flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full bg-[#FFFFFF] text-[#26221F]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-sm font-medium text-[#77675A]">
              No email reset in this version 🙈 Ask your manager or admin for a fresh temp password in Settings ⚙️.
            </p>
            <button
              type="button"
              onClick={() => setForgotOpen(false)}
              className="sticker-btn mt-4 min-h-[48px] w-full rounded-full bg-[#FFC531] px-4 text-sm font-black text-[#26221F]"
            >
              ✓ Got it
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
