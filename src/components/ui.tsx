import type { LucideIcon } from "lucide-react";
import {
  AlarmClock,
  BellRing,
  ChefHat,
  CheckCheck,
  CircleDollarSign,
  HandCoins,
  PauseCircle,
  Sparkles,
  Undo2,
  UtensilsCrossed,
  XCircle,
} from "lucide-react";
import {
  STATUS_STYLE,
  type KitchenStatus,
  type PaymentStatus,
} from "@/lib/status.ts";

/* ---------- Dish monogram (replaces food stickers) ---------- */

/** @deprecated Luxury redesign: dish tiles use a serif monogram, not emoji. */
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

/** Elegant serif initial(s) used where a dish photo is absent. */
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
      className={`font-display inline-block select-none font-semibold tracking-wide text-ink/70 ${className}`}
    >
      {initials || <UtensilsCrossed className="h-6 w-6" />}
    </span>
  );
}

/* ---------- Status pills ---------- */

const KITCHEN_ICONS: Record<KitchenStatus | "overdue", LucideIcon> = {
  new: Sparkles,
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
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] ${className}`}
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
  unpaid: { bg: "#FEE2E2", fg: "#991B1B" },
  partially_paid: { bg: "#FEF3C7", fg: "#92400E" },
  paid: { bg: "#DCFCE7", fg: "#166534" },
  refunded: { bg: "#FFEDD5", fg: "#9A3412" },
  voided: { bg: "#F1F5F9", fg: "#334155" },
};

export function PayPill({ status, className = "" }: { status: PaymentStatus; className?: string }) {
  const Icon = PAY_ICONS[status];
  const tone = PAY_TONES[status];
  const label = { unpaid: "Unpaid", partially_paid: "Partial", paid: "Paid", refunded: "Refunded", voided: "Voided" }[status];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] ${className}`}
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
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <div className="mb-1.5 flex items-center gap-2" aria-hidden="true">
          <span className="h-px w-8 bg-gold" />
          {Icon && <Icon className="h-4 w-4 text-gold" />}
        </div>
        <h1 className="font-display text-[28px] font-semibold leading-tight text-ink">{title}</h1>
        {hint && <p className="mt-0.5 text-[13px] font-medium text-muted">{hint}</p>}
      </div>
      {children && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">{children}</div>}
    </div>
  );
}

export function EmptyState({ title, hint }: { emoji: string; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full border border-border-subtle bg-canvas" aria-hidden="true">
        <UtensilsCrossed className="h-6 w-6 text-gold" />
      </span>
      <p className="font-display text-lg font-semibold text-ink">{title}</p>
      {hint && <p className="max-w-xs text-sm font-medium text-muted">{hint}</p>}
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
      className={`sticker-btn flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-surface px-2 text-ink ${className}`}
    >
      {children}
    </button>
  );
}
