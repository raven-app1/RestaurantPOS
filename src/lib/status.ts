export type KitchenStatus =
  | "held"
  | "new"
  | "preparing"
  | "ready"
  | "served"
  | "cancelled";

export type PaymentStatus =
  | "unpaid"
  | "partially_paid"
  | "paid"
  | "refunded"
  | "voided";

export type OrderType = "dine_in" | "takeaway" | "delivery";

export type TableDisplayStatus = "available" | "occupied" | "preparing" | "ready";

export type OnlineState = "online" | "syncing" | "offline";

export const KITCHEN_TRANSITIONS: Record<KitchenStatus, readonly KitchenStatus[]> = {
  held: ["new", "cancelled"],
  new: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["served", "cancelled"],
  served: [],
  cancelled: [],
};

export function canTransitionKitchenStatus(
  from: KitchenStatus,
  to: KitchenStatus
): boolean {
  return KITCHEN_TRANSITIONS[from].includes(to);
}

export interface StatusStyleToken {
  label: string;
  accentHex: string;
  bgHex: string;
  textHex: string;
}

/**
 * Canonical status palette resolving mockup discrepancies across KDS, Recent Orders, and Floor Plan.
 */
export const STATUS_STYLE: Record<KitchenStatus | "overdue", StatusStyleToken> = {
  new: {
    label: "New",
    accentHex: "#3B82F6",
    bgHex: "#DBEAFE",
    textHex: "#1D4ED8",
  },
  preparing: {
    label: "Preparing",
    accentHex: "#F59E0B",
    bgHex: "#FEF3C7",
    textHex: "#92400E",
  },
  ready: {
    label: "Ready",
    accentHex: "#22C55E",
    bgHex: "#DCFCE7",
    textHex: "#166534",
  },
  served: {
    label: "Served",
    accentHex: "#64748B",
    bgHex: "#F1F5F9",
    textHex: "#334155",
  },
  held: {
    label: "Held",
    accentHex: "#F97316",
    bgHex: "#FFEDD5",
    textHex: "#9A3412",
  },
  cancelled: {
    label: "Cancelled",
    accentHex: "#EF4444",
    bgHex: "#FEE2E2",
    textHex: "#991B1B",
  },
  overdue: {
    label: "Overdue",
    accentHex: "#EF4444",
    bgHex: "#FEE2E2",
    textHex: "#991B1B",
  },
};

export const TABLE_STATUS_STYLE: Record<
  TableDisplayStatus,
  { label: string; dotHex: string; borderHex: string; bgHex: string; textHex: string }
> = {
  occupied: {
    label: "Occupied",
    dotHex: "#C2410C",
    borderHex: "#C2410C",
    bgHex: "#FDEBDD",
    textHex: "#9A3412",
  },
  available: {
    label: "Available",
    dotHex: "#D8C3A5",
    borderHex: "#D8C3A5",
    bgHex: "#FFFDF8",
    textHex: "#2B1A12",
  },
  preparing: {
    label: "Preparing",
    dotHex: "#F59E0B",
    borderHex: "#F59E0B",
    bgHex: "#FEF3C7",
    textHex: "#92400E",
  },
  ready: {
    label: "Ready",
    dotHex: "#22C55E",
    borderHex: "#22C55E",
    bgHex: "#DCFCE7",
    textHex: "#166534",
  },
};

export const ONLINE_STATUS_STYLE: Record<OnlineState, { label: string; dotHex: string }> = {
  online: { label: "Online", dotHex: "#22C55E" },
  syncing: { label: "Syncing", dotHex: "#F59E0B" },
  offline: { label: "Offline queue", dotHex: "#EF4444" },
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  unpaid: "Unpaid",
  partially_paid: "Partial",
  paid: "Paid",
  refunded: "Refunded",
  voided: "Voided",
};

export interface TableOrderSnapshot {
  type: OrderType;
  kitchenStatus: KitchenStatus;
  paymentStatus: PaymentStatus;
}

/**
 * Derives table display status from associated orders. Precedence: ready > preparing > occupied > available.
 */
export function deriveTableStatus(orders: readonly TableOrderSnapshot[]): TableDisplayStatus {
  let hasPreparing = false;
  let hasOccupied = false;

  for (const order of orders) {
    if (order.kitchenStatus === "cancelled") continue;
    if (order.paymentStatus === "voided" || order.paymentStatus === "refunded") continue;

    if (order.kitchenStatus === "ready") {
      return "ready";
    }
    if (order.kitchenStatus === "preparing") {
      hasPreparing = true;
      continue;
    }
    if (order.kitchenStatus === "held" && order.type === "dine_in") {
      hasOccupied = true;
      continue;
    }
    if (
      order.kitchenStatus === "new" ||
      order.paymentStatus === "unpaid" ||
      order.paymentStatus === "partially_paid"
    ) {
      hasOccupied = true;
    }
  }

  if (hasPreparing) return "preparing";
  if (hasOccupied) return "occupied";
  return "available";
}
