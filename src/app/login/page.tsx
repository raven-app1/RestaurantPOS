"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, User, X } from "lucide-react";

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

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-[#111C33] p-4">
      <div
        className="w-full max-w-sm rounded-2xl border border-[#FFFFFF]/15 bg-[#111C33]/90 p-7 text-[#FFFFFF] shadow-xl"
      >
        <div className="mb-6 flex flex-col items-center text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="RestroPOS" width={56} height={56} className="mb-3 rounded-xl" />
          <h1 className="text-2xl font-bold tracking-tight">RestroPOS</h1>
          <p className="mt-1 text-sm text-[#CBD5E1]">Good Food. Happy Customers.</p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2 text-sm text-[#991B1B]"
          >
            {error}
          </div>
        )}

        {!mustChange ? (
          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label htmlFor="username" className="sr-only">
                Username
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                <input
                  id="username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username"
                  className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] pl-9 pr-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="sr-only">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] pl-9 pr-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="mt-2 min-h-[44px] w-full rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-[#FFFFFF] transition hover:bg-[#1D4ED8] disabled:opacity-60"
            >
              {busy ? "Signing in..." : "Login"}
            </button>

            <button
              type="button"
              onClick={() => setForgotOpen(true)}
              className="mt-2 block min-h-[44px] w-full text-center text-sm text-[#CBD5E1] underline-offset-4 hover:text-[#FFFFFF] hover:underline"
            >
              Forgot Password?
            </button>
          </form>
        ) : (
          <form onSubmit={handleChangePassword} className="space-y-3">
            <p className="text-sm text-[#CBD5E1]">
              Temporary password detected. Set a new password (8+ characters) before entering the terminal.
            </p>
            <div>
              <label htmlFor="new-password" className="mb-1 block text-xs text-[#CBD5E1]">
                New Password
              </label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
              />
            </div>
            <div>
              <label htmlFor="confirm-password" className="mb-1 block text-xs text-[#CBD5E1]">
                Confirm New Password
              </label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="mt-2 min-h-[44px] w-full rounded-lg bg-[#22C55E] px-4 text-sm font-semibold text-[#FFFFFF] transition hover:bg-[#16A34A] disabled:opacity-60"
            >
              {busy ? "Saving..." : "Update Password"}
            </button>
          </form>
        )}
      </div>

      {forgotOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="forgot-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 text-[#0F172A] shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <h2 id="forgot-title" className="text-base font-semibold">
                Password Reset
              </h2>
              <button
                ref={dialogCloseRef}
                type="button"
                aria-label="Close dialog"
                onClick={() => setForgotOpen(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F3F4F6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-sm text-[#64748B]">
              Self-service email reset is disabled in this version. Ask your store manager or admin to issue a single-use temporary password from Settings.
            </p>
            <button
              type="button"
              onClick={() => setForgotOpen(false)}
              className="mt-4 min-h-[44px] w-full rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-[#FFFFFF]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
