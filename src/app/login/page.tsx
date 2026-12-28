"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, User, X } from "lucide-react";

const FLOATERS = [
  { emoji: "🍔", cls: "left-[6%] top-[10%] -rotate-6" },
  { emoji: "🍕", cls: "right-[8%] top-[14%] rotate-6" },
  { emoji: "🍜", cls: "left-[10%] bottom-[12%] rotate-3" },
  { emoji: "🍰", cls: "right-[10%] bottom-[16%] -rotate-3" },
  { emoji: "☕", cls: "left-[22%] top-[6%] rotate-6" },
  { emoji: "🌮", cls: "right-[22%] bottom-[6%] rotate-6" },
];

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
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

  const inputCls =
    "min-h-[52px] w-full rounded-full border-2 border-[#26221F] bg-[#FFFFFF] pl-11 pr-4 text-base font-bold text-[#26221F] placeholder:text-[#B49B82]";

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden p-4">
      {FLOATERS.map((f, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={`sticker-badge absolute hidden h-16 w-16 items-center justify-center bg-[#FFFFFF] text-3xl sm:flex ${f.cls}`}
        >
          {f.emoji}
        </span>
      ))}

      <div className="sticker-card pop-in relative w-full max-w-sm -rotate-1 p-7">
        <div className="mb-5 flex flex-col items-center text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="RestroPOS" width={64} height={64} className="-rotate-3 rounded-2xl" />
          <h1 className="mt-3 text-3xl font-black tracking-tight text-[#26221F]">
            Restro<span className="text-[#E8501E]">POS</span> 🍽️
          </h1>
          <p className="mt-1 text-sm font-bold text-[#77675A]">Good food. Fast hands. 😋</p>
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
          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label htmlFor="username" className="sr-only">
                Username
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#E8501E]" aria-hidden="true" />
                <input
                  id="username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="👤 Username"
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="sr-only">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#E8501E]" aria-hidden="true" />
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="🔒 Password"
                  className={inputCls}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="sticker-btn flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-[#E8501E] px-4 text-base font-black text-[#FFFFFF] disabled:opacity-60"
            >
              {busy ? "⏳…" : "🚀 Let's go"}
            </button>

            <button
              type="button"
              onClick={() => setForgotOpen(true)}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 text-sm font-bold text-[#77675A] hover:text-[#26221F]"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              Forgot password? 🔑
            </button>
          </form>
        ) : (
          <form onSubmit={handleChangePassword} className="space-y-3">
            <p className="flex items-start gap-2 text-sm font-bold text-[#77675A]">
              <span aria-hidden="true">🔑</span>
              <span>Temp password detected. Pick a new one (8+ chars) to jump in.</span>
            </p>
            <div>
              <label htmlFor="new-password" className="mb-1 block text-xs font-black text-[#77675A]">
                🔒 New password
              </label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="min-h-[52px] w-full rounded-full border-2 border-[#26221F] bg-[#FFFFFF] px-4 text-base font-bold"
              />
            </div>
            <div>
              <label htmlFor="confirm-password" className="mb-1 block text-xs font-black text-[#77675A]">
                ✓ Again
              </label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="min-h-[52px] w-full rounded-full border-2 border-[#26221F] bg-[#FFFFFF] px-4 text-base font-bold"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="sticker-btn flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#FFC531] px-4 text-base font-black text-[#26221F] disabled:opacity-60"
            >
              {busy ? "⏳…" : "✓ Save & go"}
            </button>
          </form>
        )}
      </div>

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
