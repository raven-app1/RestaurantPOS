"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BadgePercent,
  Ban,
  Check,
  Coins,
  Globe,
  KeyRound,
  Percent,
  ReceiptText,
  ScrollText,
  Settings,
  Store,
  UserPlus,
  Users,
} from "lucide-react";
import { useAppContext } from "@/components/Shell.tsx";
import { PageHead } from "@/components/ui.tsx";
import type { UserRole } from "@/lib/db.ts";

interface UserRow {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  active: boolean;
  forcePasswordChange: boolean;
}

interface AuditRow {
  id: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string;
  createdAt: string;
}

const ROLE_EMOJI: Record<UserRole, string> = {
  waiter: "",
  kitchen: "",
  cashier: "",
  manager: "",
  admin: "",
};

const inputCls =
  "min-h-[52px] w-full rounded-2xl border border-border-subtle bg-surface px-4 text-sm font-bold text-ink transition focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/20";

function Field({
  id,
  label,
  emoji,
  icon: Icon,
  children,
}: {
  id: string;
  label: string;
  emoji: string;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 flex items-center gap-1.5 text-xs font-black text-muted">
        <span aria-hidden="true">{emoji}</span>
        <Icon className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
        {label}
      </label>
      {children}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  emoji,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  emoji: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-sm font-extrabold text-ink">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={`sticker-badge flex h-8 w-14 shrink-0 items-center rounded-full px-1 transition ${
          checked ? "justify-end bg-primary" : "justify-start bg-neutral-btn"
        }`}
      >
        <span className="flex h-5 w-5 items-center justify-center rounded-full border border-border-subtle bg-surface text-[10px] font-black">
          {checked ? "" : "•"}
        </span>
      </span>
      <span aria-hidden="true">{emoji}</span>
      {label}
    </label>
  );
}

export default function SettingsPage() {
  const { settings, hasCap } = useAppContext();
  const [name, setName] = useState(settings.name);
  const [currency, setCurrency] = useState(settings.currency);
  const [taxPercent, setTaxPercent] = useState((settings.taxBps / 100).toString());
  const [servicePercent, setServicePercent] = useState(
    (settings.serviceChargeBps / 100).toString()
  );
  const [taxInclusive, setTaxInclusive] = useState(settings.taxInclusive);
  const [discountBeforeTax, setDiscountBeforeTax] = useState(
    settings.discountBeforeTax
  );
  const [timezone, setTimezone] = useState(settings.timezone);
  const [allowNegativeStock, setAllowNegativeStock] = useState(
    settings.allowNegativeStock
  );
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [users, setUsers] = useState<UserRow[]>([]);
  const [newUsername, setNewUsername] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("waiter");
  const [issuedTemp, setIssuedTemp] = useState<{ username: string; password: string } | null>(null);

  const [events, setEvents] = useState<AuditRow[]>([]);

  const loadAdminPanels = useCallback(async () => {
    if (hasCap("users:manage")) {
      const res = await fetch("/api/users", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { users: UserRow[] };
        setUsers(data.users);
      }
    }
    if (hasCap("audit:read")) {
      const res = await fetch("/api/audit?limit=20", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { events: AuditRow[] };
        setEvents(data.events);
      }
    }
  }, [hasCap]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadAdminPanels();
    }, 0);
    return () => clearTimeout(id);
  }, [loadAdminPanels]);

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        currency: currency.trim().toUpperCase(),
        taxBps: Math.round(Number(taxPercent) * 100),
        serviceChargeBps: Math.round(Number(servicePercent) * 100),
        taxInclusive,
        discountBeforeTax,
        timezone: timezone.trim(),
        allowNegativeStock,
        receiptFooter: receiptFooter.trim(),
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Failed to save settings");
      return;
    }
    setMessage("Settings saved.");
    void loadAdminPanels();
  }

  async function createUser(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setIssuedTemp(null);
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: newUsername.trim(),
        name: newName.trim(),
        role: newRole,
      }),
    });
    const data = (await res.json()) as {
      error?: string;
      user?: UserRow;
      temporaryPassword?: string;
    };
    if (!res.ok) {
      setError(data.error ?? "Failed to create user");
      return;
    }
    if (data.user && data.temporaryPassword) {
      setIssuedTemp({ username: data.user.username, password: data.temporaryPassword });
    }
    setNewUsername("");
    setNewName("");
    void loadAdminPanels();
  }

  async function userAction(user: UserRow, action: "reset_password" | "deactivate" | "activate") {
    setError(null);
    setIssuedTemp(null);
    const res = await fetch("/api/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: user.id, action }),
    });
    const data = (await res.json()) as {
      error?: string;
      temporaryPassword?: string;
    };
    if (!res.ok) {
      setError(data.error ?? "Action failed");
      return;
    }
    if (data.temporaryPassword) {
      setIssuedTemp({ username: user.username, password: data.temporaryPassword });
    }
    void loadAdminPanels();
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4">
      <PageHead icon={Settings} emoji="" title="Settings" hint="Shop rules and crew" />

      {message && (
        <div role="status" className="sticker-card flex items-center gap-2 bg-[#DCFCE7] px-3 py-2 text-sm font-bold text-[#166534]">
           {message}
        </div>
      )}
      {error && (
        <div role="alert" className="sticker-card flex items-center gap-2 bg-[#FEE2E2] px-3 py-2 text-sm font-bold text-[#991B1B]">
           {error}
        </div>
      )}

      <form
        onSubmit={saveSettings}
        className="sticker-card space-y-4 p-5"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field id="s-name" label="Shop name" emoji="" icon={Store}>
            <input
              id="s-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field id="s-currency" label="Currency" emoji="" icon={Coins}>
            <input
              id="s-currency"
              required
              maxLength={3}
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              className={inputCls}
            />
          </Field>
          <Field id="s-tz" label="Timezone" emoji="" icon={Globe}>
            <input
              id="s-tz"
              required
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field id="s-tax" label="Tax %" emoji="" icon={Percent}>
            <input
              id="s-tax"
              type="number"
              step="0.01"
              min="0"
              max="50"
              value={taxPercent}
              onChange={(e) => setTaxPercent(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field id="s-service" label="Service %" emoji="" icon={BadgePercent}>
            <input
              id="s-service"
              type="number"
              step="0.01"
              min="0"
              max="50"
              value={servicePercent}
              onChange={(e) => setServicePercent(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field id="s-footer" label="Receipt footer" emoji="" icon={ReceiptText}>
            <input
              id="s-footer"
              value={receiptFooter}
              onChange={(e) => setReceiptFooter(e.target.value)}
              className={inputCls}
            />
          </Field>
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-3">
          <Toggle checked={taxInclusive} onChange={setTaxInclusive} label="Tax-inclusive" emoji="" />
          <Toggle checked={discountBeforeTax} onChange={setDiscountBeforeTax} label="Discount before tax" emoji="" />
          <Toggle checked={allowNegativeStock} onChange={setAllowNegativeStock} label="Allow negative stock" emoji="" />
        </div>

        <button
          type="submit"
          className="sticker-btn flex min-h-[52px] items-center gap-2 rounded-full bg-primary px-6 text-base font-extrabold text-white shadow-[0_14px_28px_-12px_rgb(188_74_31/0.7)]"
        >
          <Check className="h-5 w-5" aria-hidden="true" />
          Save settings
        </button>
      </form>

      {hasCap("users:manage") && (
        <section className="sticker-card space-y-4 p-5">
          <h2 className="flex items-center gap-2 text-base font-black text-ink">
            <span className="sticker-badge flex h-9 w-9 items-center justify-center bg-gold text-coal" aria-hidden="true">
              <Users className="h-5 w-5" />
            </span>
            Crew 
          </h2>

          {issuedTemp && (
            <div
              role="status"
              className="sticker-badge flex flex-wrap items-center gap-2 bg-[#FEF3C7] px-4 py-3 text-sm font-bold text-[#92400E]"
            >
               Temp password for <strong>{issuedTemp.username}</strong>:
              <code className="rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 font-mono font-black text-ink">
                {issuedTemp.password}
              </code>
              <span>(copy now, they must change it)</span>
            </div>
          )}

          <form onSubmit={createUser} className="flex flex-wrap items-end gap-2">
            <input
              required
              aria-label="Username"
              placeholder=" Username"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              className={`${inputCls} w-44`}
            />
            <input
              required
              aria-label="Display name"
              placeholder=" Display name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className={`${inputCls} w-44`}
            />
            <select
              aria-label="Role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className={`${inputCls} w-44`}
            >
              <option value="waiter"> Waiter</option>
              <option value="kitchen"> Kitchen</option>
              <option value="cashier"> Cashier</option>
              <option value="manager"> Manager</option>
              <option value="admin"> Admin</option>
            </select>
            <button
              type="submit"
              className="sticker-btn flex min-h-[48px] items-center gap-1.5 rounded-full bg-[#3F7A52] px-4 text-sm font-black text-white"
            >
              <UserPlus className="h-5 w-5" aria-hidden="true" />
              Add crew
            </button>
          </form>

          <ul className="space-y-2 text-sm">
            {users.map((u) => {
              const initials = u.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
              return (
                <li
                  key={u.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-subtle px-3 py-2.5 ${u.active ? "bg-canvas" : "bg-[#FEE2E2] opacity-70"}`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="sticker-badge flex h-10 w-10 items-center justify-center bg-gold text-sm font-black text-coal" aria-hidden="true">
                      {initials}
                    </span>
                    <div>
                      <div className="font-extrabold leading-tight text-ink">{u.name}</div>
                      <div className="text-xs font-bold text-muted">
                        {ROLE_EMOJI[u.role]} {u.username} · {u.role}
                        {u.forcePasswordChange ? " ·  temp" : ""}
                        {!u.active ? " ·  off" : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void userAction(u, "reset_password")}
                      aria-label={`Issue temporary password for ${u.name}`}
                      className="sticker-btn flex min-h-[40px] items-center gap-1 rounded-full bg-surface px-3 text-xs font-extrabold text-ink"
                    >
                      <KeyRound className="h-4 w-4" aria-hidden="true" /> 
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void userAction(u, u.active ? "deactivate" : "activate")
                      }
                      aria-label={u.active ? `Deactivate ${u.name}` : `Activate ${u.name}`}
                      className={`sticker-btn flex min-h-[40px] items-center gap-1 rounded-full px-3 text-xs font-extrabold text-white ${
                        u.active ? "bg-[#EF4444]" : "bg-[#3F7A52]"
                      }`}
                    >
                      {u.active ? <Ban className="h-4 w-4" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
                      {u.active ? "Off" : "On"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {hasCap("audit:read") && events.length > 0 && (
        <section className="sticker-card p-5">
          <h2 className="mb-3 flex items-center gap-2 text-base font-black text-ink">
            <span className="sticker-badge flex h-9 w-9 items-center justify-center bg-[#DBEAFE]" aria-hidden="true">
              <ScrollText className="h-5 w-5" />
            </span>
            Activity 
          </h2>
          <ul className="space-y-2 text-xs">
            {events.map((e) => (
              <li
                key={e.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-canvas px-3 py-2"
              >
                <span className="flex flex-wrap items-center gap-1.5 font-bold text-ink">
                  <span className="sticker-badge bg-gold px-2 py-0.5 font-black text-coal">{e.action}</span>
                  <span className="text-muted">
                    by {e.actorRole} · {e.entityType}
                    {e.reason ? ` · "${e.reason}"` : ""}
                  </span>
                </span>
                <span className="font-bold text-muted">
                  {new Date(e.createdAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
