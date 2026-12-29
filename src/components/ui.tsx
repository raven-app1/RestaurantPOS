import type { LucideIcon } from "lucide-react";
import {
  AlarmClock,
  BellRing,
  ChefHat,
  CheckCheck,
  CircleDollarSign,
  Flame,
  HandCoins,
  PauseCircle,
  Undo2,
  UtensilsCrossed,
  XCircle,
} from "lucide-react";
import {
  STATUS_STYLE,
  type KitchenStatus,
  type PaymentStatus,
} from "@/lib/status.ts";

/* ---------- Brand ---------- */

/** Ember flame squircle used across the shell, login, and empty states. */
export function BrandMark({ className = "h-11 w-11" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#E0703A] to-[#BC4A1F] text-white shadow-[0_8px_20px_-8px_rgb(188_74_31/0.8)] ${className}`}
    >
      <Flame className="h-[58%] w-[58%]" strokeWidth={2.2} />
    </span>
  );
}

/* ---------- Dish monogram ---------- */

/** @deprecated Dish tiles use a warm monogram, not emoji. */
export function foodEmoji(_name: string): string {
  void _name;
  return "";
}

const TILE_TONES = ["var(--tile-1)", "var(--tile-2)", "var(--tile-3)", "var(--tile-4)", "var(--tile-5)", "var(--tile-6)"];

export function tileTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 33 + name.charCodeAt(i)) >>> 0;
  return TILE_TONES[hash % TILE_TONES.length]!;
}

/** Bold display initial(s) used where a dish photo is absent. */
export function FoodSticker({ name, className = "text-4xl" }: { name: string; className?: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={`font-display inline-block select-none font-extrabold tracking-tight text-primary ${className}`}
    >
      {initials || <UtensilsCrossed className="h-6 w-6" />}
    </span>
  );
}

/* ---------- Status pills ---------- */

const KITCHEN_ICONS: Record<KitchenStatus | "overdue", LucideIcon> = {
  new: Flame,
  preparing: ChefHat,
  ready: BellRing,
  served: CheckCheck,
  held: PauseCircle,
  cancelled: XCircle,
  overdue: AlarmClock,
};

export function KitchenPill({
  status,
  overdue = false,
  className = "",
}: {
  status: KitchenStatus;
  overdue?: boolean;
  className?: string;
}) {
  const key = overdue ? "overdue" : status;
  const meta = STATUS_STYLE[key];
  const Icon = KITCHEN_ICONS[key];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] ${className}`}
      style={{ backgroundColor: meta.bgHex, color: meta.textHex }}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {meta.label}
    </span>
  );
}

const PAY_ICONS: Record<PaymentStatus, LucideIcon> = {
  unpaid: HandCoins,
  partially_paid: CircleDollarSign,
  paid: CheckCheck,
  refunded: Undo2,
  voided: XCircle,
};

const PAY_TONES: Record<PaymentStatus, { bg: string; fg: string }> = {
  unpaid: { bg: "#FDE8E0", fg: "#9A3412" },
  partially_paid: { bg: "#FDF0D5", fg: "#92400E" },
  paid: { bg: "#E2F2E4", fg: "#166534" },
  refunded: { bg: "#FDEBDD", fg: "#9A3412" },
  voided: { bg: "#F1EADF", fg: "#5C4633" },
};

export function PayPill({ status, className = "" }: { status: PaymentStatus; className?: string }) {
  const Icon = PAY_ICONS[status];
  const tone = PAY_TONES[status];
  const label = { unpaid: "Unpaid", partially_paid: "Partial", paid: "Paid", refunded: "Refunded", voided: "Voided" }[status];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] ${className}`}
      style={{ backgroundColor: tone.bg, color: tone.fg }}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {label}
    </span>
  );
}

/* ---------- Shared page chrome ---------- */

export function PageHead({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon?: LucideIcon;
  emoji?: string;
  title: string;
  hint?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {Icon && (
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-navy text-gold shadow-[0_10px_24px_-12px_rgb(36_21_17/0.7)]" aria-hidden="true">
            <Icon className="h-6 w-6" />
          </span>
        )}
        <div className="min-w-0">
          <h1 className="truncate text-[26px] font-extrabold leading-tight text-ink">{title}</h1>
          {hint && <p className="truncate text-[13px] font-semibold text-muted">{hint}</p>}
        </div>
      </div>
      {children && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">{children}</div>}
    </div>
  );
}

export function EmptyState({ title, hint }: { emoji: string; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-3xl border border-dashed border-primary/50 bg-sand text-primary" aria-hidden="true">
        <UtensilsCrossed className="h-7 w-7" />
      </span>
      <p className="font-display text-lg font-bold text-ink">{title}</p>
      {hint && <p className="max-w-xs text-sm font-semibold text-muted">{hint}</p>}
    </div>
  );
}

export function IconBtn({
  label,
  children,
  onClick,
  className = "",
  type = "button",
}: {
  label: string;
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`sticker-btn flex min-h-[44px] min-w-[44px] items-center justify-center rounded-2xl bg-surface px-2 text-ink ${className}`}
    >
      {children}
    </button>
  );
}
