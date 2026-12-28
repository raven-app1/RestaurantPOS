"use client";

import { useCallback, useEffect, useState } from "react";
import { useAppContext } from "@/components/Shell.tsx";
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
      <div>
        <h1 className="text-xl font-bold text-[#0F172A]">Settings</h1>
        <p className="text-xs text-[#64748B]">
          Branch pricing rules, timezone, staff accounts, and audit trail
        </p>
      </div>

      {message && (
        <div role="status" className="rounded-lg bg-[#DCFCE7] px-3 py-2 text-sm text-[#166534]">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-lg bg-[#FEE2E2] px-3 py-2 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      <form
        onSubmit={saveSettings}
        className="space-y-4 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-sm"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="s-name" className="mb-1 block text-xs text-[#64748B]">
              Store Name
            </label>
            <input
              id="s-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="s-currency" className="mb-1 block text-xs text-[#64748B]">
              Currency (ISO 4217)
            </label>
            <input
              id="s-currency"
              required
              maxLength={3}
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="s-tz" className="mb-1 block text-xs text-[#64748B]">
              IANA Timezone
            </label>
            <input
              id="s-tz"
              required
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="s-tax" className="mb-1 block text-xs text-[#64748B]">
              Tax Rate (%)
            </label>
            <input
              id="s-tax"
              type="number"
              step="0.01"
              min="0"
              max="50"
              value={taxPercent}
              onChange={(e) => setTaxPercent(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="s-service" className="mb-1 block text-xs text-[#64748B]">
              Service Charge (%)
            </label>
            <input
              id="s-service"
              type="number"
              step="0.01"
              min="0"
              max="50"
              value={servicePercent}
              onChange={(e) => setServicePercent(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="s-footer" className="mb-1 block text-xs text-[#64748B]">
              Receipt Footer
            </label>
            <input
              id="s-footer"
              value={receiptFooter}
              onChange={(e) => setReceiptFooter(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#E5E7EB] px-3 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-5 text-sm text-[#0F172A]">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={taxInclusive}
              onChange={(e) => setTaxInclusive(e.target.checked)}
            />
            Tax-inclusive pricing
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={discountBeforeTax}
              onChange={(e) => setDiscountBeforeTax(e.target.checked)}
            />
            Apply discount before tax
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={allowNegativeStock}
              onChange={(e) => setAllowNegativeStock(e.target.checked)}
            />
            Allow negative stock
          </label>
        </div>

        <button
          type="submit"
          className="min-h-[44px] rounded-lg bg-[#2563EB] px-5 text-sm font-semibold text-[#FFFFFF]"
        >
          Save Settings
        </button>
      </form>

      {hasCap("users:manage") && (
        <section className="space-y-4 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-sm">
          <h2 className="text-base font-bold text-[#0F172A]">Staff Accounts</h2>

          {issuedTemp && (
            <div
              role="status"
              className="rounded-lg border border-[#F59E0B] bg-[#FEF3C7] p-3 text-sm text-[#92400E]"
            >
              One-time temporary password for <strong>{issuedTemp.username}</strong>:{" "}
              <code className="rounded bg-[#FFFFFF] px-2 py-0.5 font-mono font-bold text-[#0F172A]">
                {issuedTemp.password}
              </code>{" "}
              (copy now; user must change it on login).
            </div>
          )}

          <form onSubmit={createUser} className="flex flex-wrap items-end gap-3">
            <input
              required
              placeholder="Username"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              className="min-h-[44px] rounded-lg border border-[#E5E7EB] px-3 text-sm"
            />
            <input
              required
              placeholder="Display name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="min-h-[44px] rounded-lg border border-[#E5E7EB] px-3 text-sm"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="min-h-[44px] rounded-lg border border-[#E5E7EB] px-3 text-sm"
            >
              <option value="waiter">Waiter</option>
              <option value="kitchen">Kitchen</option>
              <option value="cashier">Cashier</option>
              <option value="manager">Manager</option>
              <option value="admin">Admin</option>
            </select>
            <button
              type="submit"
              className="min-h-[44px] rounded-lg bg-[#22C55E] px-4 text-sm font-semibold text-[#FFFFFF]"
            >
              Create User
            </button>
          </form>

          <ul className="divide-y divide-[#E5E7EB] text-sm">
            {users.map((u) => (
              <li
                key={u.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div>
                  <span className="font-semibold text-[#0F172A]">{u.name}</span>{" "}
                  <span className="text-xs text-[#64748B]">
                    ({u.username} • {u.role}
                    {u.forcePasswordChange ? " • temp password" : ""}
                    {!u.active ? " • inactive" : ""})
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void userAction(u, "reset_password")}
                    className="min-h-[36px] rounded-lg bg-[#F3F4F6] px-3 text-xs font-semibold text-[#0F172A]"
                  >
                    Issue Temp Password
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void userAction(u, u.active ? "deactivate" : "activate")
                    }
                    className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold ${
                      u.active
                        ? "bg-[#FEE2E2] text-[#991B1B]"
                        : "bg-[#DCFCE7] text-[#166534]"
                    }`}
                  >
                    {u.active ? "Deactivate" : "Activate"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {hasCap("audit:read") && events.length > 0 && (
        <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-sm">
          <h2 className="mb-3 text-base font-bold text-[#0F172A]">Recent Audit Events</h2>
          <ul className="divide-y divide-[#E5E7EB] text-xs">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  <strong className="text-[#0F172A]">{e.action}</strong>{" "}
                  <span className="text-[#64748B]">
                    by {e.actorRole} on {e.entityType}
                    {e.reason ? ` — ${e.reason}` : ""}
                  </span>
                </span>
                <span className="text-[#64748B]">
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
