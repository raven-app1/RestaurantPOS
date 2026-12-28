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
  XCircle,
} from "lucide-react";
import {
  STATUS_STYLE,
  type KitchenStatus,
  type PaymentStatus,
} from "@/lib/status.ts";

/* ---------- Food stickers (emoji art direction, per user request) ---------- */

const FOOD_EMOJI: Array<[string, string]> = [
  ["burger", "🍔"], ["pizza", "🍕"], ["sushi", "🍣"], ["sashimi", "🍣"], ["ramen", "🍜"],
  ["noodle", "🍜"], ["pasta", "🍝"], ["spaghetti", "🍝"], ["taco", "🌮"], ["burrito", "🌯"],
  ["wrap", "🌯"], ["salad", "🥗"], ["soup", "🍲"], ["stew", "🍲"], ["curry", "🍛"],
  ["rice", "🍛"], ["steak", "🥩"], ["beef", "🥩"], ["pork", "🍖"], ["chicken", "🍗"],
  ["duck", "🦆"], ["fish", "🐟"], ["salmon", "🐟"], ["shrimp", "🦐"], ["prawn", "🦐"],
  ["crab", "🦀"], ["lobster", "🦞"], ["fries", "🍟"], ["sandwich", "🥪"], ["toast", "🍞"],
  ["egg", "🍳"], ["breakfast", "🍳"], ["pancake", "🥞"], ["waffle", "🧇"], ["bowl", "🥣"],
  ["dumpling", "🥟"], ["bao", "🥟"], ["dim sum", "🥟"], ["cake", "🍰"], ["dessert", "🍰"],
  ["pie", "🥧"], ["cookie", "🍪"], ["brownie", "🍫"], ["chocolate", "🍫"], ["ice cream", "🍦"],
  ["gelato", "🍦"], ["coffee", "☕"], ["latte", "☕"], ["cappuccino", "☕"], ["tea", "🍵"],
  ["matcha", "🍵"], ["juice", "🧃"], ["smoothie", "🥤"], ["shake", "🥤"], ["soda", "🥤"],
  ["cola", "🥤"], ["beer", "🍺"], ["wine", "🍷"], ["cocktail", "🍹"], ["mojito", "🍹"],
  ["avocado", "🥑"], ["cheese", "🧀"], ["bread", "🍞"], ["croissant", "🥐"], ["pretzel", "🥨"],
  ["popcorn", "🍿"], ["donut", "🍩"], ["doughnut", "🍩"], ["fruit", "🍎"], ["berry", "🍓"],
  ["mango", "🥭"], ["lemon", "🍋"], ["peach", "🍑"], ["grape", "🍇"], ["watermelon", "🍉"],
  ["banana", "🍌"], ["pineapple", "🍍"], ["boba", "🧋"], ["milk tea", "🧋"], ["bubble", "🧋"],
];

const FOOD_POOL = ["🍔", "🍕", "🌮", "🍜", "🥗", "🍰", "☕", "🍟", "🥪", "🍩", "🍦", "🍗"];

export function foodEmoji(name: string): string {
  const n = name.toLowerCase();
  for (const [key, emoji] of FOOD_EMOJI) {
    if (n.includes(key)) return emoji;
  }
  let hash = 0;
  for (let i = 0; i < n.length; i++) hash = (hash * 31 + n.charCodeAt(i)) >>> 0;
  return FOOD_POOL[hash % FOOD_POOL.length]!;
}

const TILE_TONES = ["#FFEDCB", "#FFE3D3", "#DCFCE7", "#DBEAFE", "#FCE7F3", "#FEF3C7"];

export function tileTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 33 + name.charCodeAt(i)) >>> 0;
  return TILE_TONES[hash % TILE_TONES.length]!;
}

export function FoodSticker({ name, className = "text-4xl" }: { name: string; className?: string }) {
  return (
    <span aria-hidden="true" className={`inline-block select-none ${className}`}>
      {foodEmoji(name)}
    </span>
  );
}

/* ---------- Status stickers ---------- */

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
      className={`sticker-badge inline-flex items-center gap-1 px-2.5 py-1 text-xs font-extrabold ${className}`}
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
      className={`sticker-badge inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-extrabold ${className}`}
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
  emoji,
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
      <div className="flex items-center gap-3">
        <span className="sticker-badge flex h-12 w-12 -rotate-3 items-center justify-center bg-[#FFC531] text-2xl" aria-hidden="true">
          {emoji ?? (Icon ? <Icon className="h-6 w-6 text-[#26221F]" /> : null)}
        </span>
        <div>
          <h1 className="text-xl font-black tracking-tight text-[#26221F]">{title}</h1>
          {hint && <p className="text-xs font-medium text-[#77675A]">{hint}</p>}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function EmptyState({ emoji, title, hint }: { emoji: string; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <span className="sticker-badge flex h-20 w-20 rotate-3 items-center justify-center bg-[#FFEDCB] text-4xl" aria-hidden="true">
        {emoji}
      </span>
      <p className="text-base font-extrabold text-[#26221F]">{title}</p>
      {hint && <p className="max-w-xs text-sm font-medium text-[#77675A]">{hint}</p>}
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
      className={`sticker-btn flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-[#FFFFFF] px-2 text-[#26221F] ${className}`}
    >
      {children}
    </button>
  );
}
