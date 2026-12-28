import {
  MongoClient,
  ObjectId,
  type ClientSession,
  type Db,
  type IndexDescription,
} from "mongodb";
import type { KitchenStatus, OrderType, PaymentStatus } from "./status.ts";

export type UserRole = "admin" | "manager" | "cashier" | "waiter" | "kitchen";
export type InventoryUnit = "g" | "ml" | "pcs";
export type InventoryReason = "sale" | "refund" | "restock" | "waste" | "adjust";
export type PaymentMethod = "cash" | "card" | "upi" | "wallet";

export interface UserDoc {
  _id: ObjectId;
  username: string;
  passwordHash: string;
  role: UserRole;
  name: string;
  active: boolean;
  forcePasswordChange: boolean;
  createdAt: Date;
}

export interface SessionDoc {
  _id: ObjectId;
  tokenHash: string;
  userId: ObjectId;
  role: UserRole;
  expiresAt: Date;
}

export interface RateLimitDoc {
  _id: string;
  count: number;
  expiresAt: Date;
}

export interface SettingsDoc {
  _id: "default";
  name: string;
  currency: string;
  taxBps: number;
  taxInclusive: boolean;
  taxRounding: "half_up";
  discountBeforeTax: boolean;
  serviceChargeBps: number;
  timezone: string;
  allowNegativeStock: boolean;
  receiptFooter: string;
  updatedAt: Date;
}

export interface SyncStateDoc {
  _id: "orders" | "menu" | "inventory";
  rev: number;
  updatedAt: Date;
}

export interface CounterDoc {
  _id: "orderNumber";
  seq: number;
}

export interface FloorDoc {
  _id: ObjectId;
  name: string;
  sortOrder: number;
}

export interface TableDoc {
  _id: ObjectId;
  floorId: ObjectId;
  code: string;
  seats: number;
  sortOrder: number;
  active: boolean;
}

export interface CategoryDoc {
  _id: ObjectId;
  name: string;
  sortOrder: number;
  active: boolean;
}

export interface MenuModifier {
  id: string;
  name: string;
  priceDeltaCents: number;
  required?: boolean;
  maxSelect?: number;
}

export interface RecipeIngredient {
  inventoryItemId: ObjectId;
  qty: number;
}

export interface MenuItemDoc {
  _id: ObjectId;
  categoryId: ObjectId;
  sku?: string;
  name: string;
  priceCents: number;
  prepMinutes: number;
  imageUrl?: string;
  modifiers: MenuModifier[];
  recipe: RecipeIngredient[];
  isAvailable: boolean;
  updatedAt: Date;
}

export interface InventoryItemDoc {
  _id: ObjectId;
  sku?: string;
  name: string;
  unit: InventoryUnit;
  qty: number;
  lowStockThreshold: number;
  costCents: number;
  updatedAt: Date;
}

export interface InventoryMovementDoc {
  _id: ObjectId;
  inventoryItemId: ObjectId;
  delta: number;
  reason: InventoryReason;
  orderId?: ObjectId;
  idempotencyKey?: string;
  createdBy: ObjectId;
  createdAt: Date;
}

export interface OrderItemModifierSnapshot {
  id: string;
  name: string;
  priceDeltaCents: number;
}

export interface OrderItemDoc {
  menuItemId: ObjectId;
  name: string;
  unitPriceCents: number;
  qty: number;
  modifiers: OrderItemModifierSnapshot[];
  note: string;
  kitchenBatch: number;
  sentAt?: Date;
}

export interface OrderCustomerSnapshot {
  name?: string;
  phone?: string;
  address?: string;
}

export interface OrderDoc {
  _id: ObjectId;
  orderNumber: number;
  clientOrderId?: string;
  type: OrderType;
  tableId?: ObjectId;
  tableCode?: string;
  guests?: number;
  customer?: OrderCustomerSnapshot;
  kitchenStatus: KitchenStatus;
  paymentStatus: PaymentStatus;
  items: OrderItemDoc[];
  subtotalCents: number;
  discountCents: number;
  serviceChargeCents: number;
  taxCents: number;
  totalCents: number;
  paidCents: number;
  taxBpsSnapshot: number;
  taxInclusiveSnapshot: boolean;
  discountBeforeTaxSnapshot: boolean;
  serviceChargeBpsSnapshot: number;
  prepEtaMinutes: number;
  stockDeductedBatches: number[];
  lastBatch: number;
  createdBy: ObjectId;
  createdAt: Date;
  updatedAt: Date;
  paidAt?: Date;
  refundedAt?: Date;
  cancelReason?: string;
}

export interface PaymentDoc {
  _id: ObjectId;
  orderId: ObjectId;
  clientPaymentId?: string;
  method: PaymentMethod;
  amountCents: number;
  tenderedCents: number;
  changeCents: number;
  refundedCents: number;
  refundOfPaymentId?: ObjectId;
  ref?: string;
  type: "charge" | "refund";
  createdBy: ObjectId;
  createdAt: Date;
}

export interface AuditEventDoc {
  _id: ObjectId;
  actorId: ObjectId;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string;
  before?: unknown;
  after?: unknown;
  createdAt: Date;
}

export interface CollectionIndexSpec {
  collection: string;
  indexes: IndexDescription[];
}

export const REQUIRED_INDEXES: readonly CollectionIndexSpec[] = [
  {
    collection: "users",
    indexes: [
      {
        name: "users_username_unique_ci",
        key: { username: 1 },
        unique: true,
        collation: { locale: "en", strength: 2 },
      },
    ],
  },
  {
    collection: "sessions",
    indexes: [
      { name: "sessions_tokenHash_unique", key: { tokenHash: 1 }, unique: true },
      { name: "sessions_expiresAt_ttl", key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    ],
  },
  {
    collection: "rateLimits",
    indexes: [
      { name: "rateLimits_expiresAt_ttl", key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    ],
  },
  {
    collection: "tables",
    indexes: [
      { name: "tables_code_unique", key: { code: 1 }, unique: true },
      { name: "tables_floor_sort", key: { floorId: 1, sortOrder: 1 } },
    ],
  },
  {
    collection: "menuItems",
    indexes: [
      { name: "menuItems_sku_unique_sparse", key: { sku: 1 }, unique: true, sparse: true },
      { name: "menuItems_avail_cat_name", key: { isAvailable: 1, categoryId: 1, name: 1 } },
    ],
  },
  {
    collection: "inventoryItems",
    indexes: [
      { name: "inventoryItems_sku_unique_sparse", key: { sku: 1 }, unique: true, sparse: true },
    ],
  },
  {
    collection: "inventoryMovements",
    indexes: [
      {
        name: "inventoryMovements_idempotency_unique_sparse",
        key: { idempotencyKey: 1 },
        unique: true,
        sparse: true,
      },
      { name: "inventoryMovements_item_created", key: { inventoryItemId: 1, createdAt: -1 } },
    ],
  },
  {
    collection: "orders",
    indexes: [
      { name: "orders_orderNumber_unique", key: { orderNumber: 1 }, unique: true },
      {
        name: "orders_clientOrderId_unique_sparse",
        key: { clientOrderId: 1 },
        unique: true,
        sparse: true,
      },
      { name: "orders_updatedAt", key: { updatedAt: 1 } },
      { name: "orders_kitchenStatus_createdAt", key: { kitchenStatus: 1, createdAt: 1 } },
      { name: "orders_paymentStatus_paidAt", key: { paymentStatus: 1, paidAt: -1 } },
      { name: "orders_createdAt_desc", key: { createdAt: -1 } },
      { name: "orders_table_payment", key: { tableId: 1, paymentStatus: 1 } },
    ],
  },
  {
    collection: "payments",
    indexes: [
      {
        name: "payments_clientPaymentId_unique_sparse",
        key: { clientPaymentId: 1 },
        unique: true,
        sparse: true,
      },
      { name: "payments_order_created", key: { orderId: 1, createdAt: 1 } },
      { name: "payments_created_method", key: { createdAt: -1, method: 1 } },
    ],
  },
  {
    collection: "auditEvents",
    indexes: [
      { name: "auditEvents_entity_created", key: { entityType: 1, entityId: 1, createdAt: -1 } },
      { name: "auditEvents_created_desc", key: { createdAt: -1 } },
    ],
  },
];

declare global {
  var _mongoClientPromise: Promise<MongoClient> | undefined;
}

function getPoolSize(): number {
  const raw = Number(process.env.MONGO_MAX_POOL_SIZE ?? "3");
  if (!Number.isFinite(raw) || raw < 1) return 3;
  return Math.min(Math.floor(raw), 50);
}

export function getMongoClient(): Promise<MongoClient> {
  if (!globalThis._mongoClientPromise) {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      throw new Error("MONGODB_URI environment variable is not set");
    }
    const client = new MongoClient(uri, {
      minPoolSize: 0,
      maxPoolSize: getPoolSize(),
      maxIdleTimeMS: 60000,
      serverSelectionTimeoutMS: 5000,
      retryWrites: true,
    });
    globalThis._mongoClientPromise = client.connect().catch((err: unknown) => {
      globalThis._mongoClientPromise = undefined;
      throw err;
    });
  }
  return globalThis._mongoClientPromise;
}

export async function getDb(): Promise<Db> {
  const client = await getMongoClient();
  const dbName = process.env.MONGODB_DB?.trim();
  return dbName ? client.db(dbName) : client.db();
}

function isRetryableTransactionError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const candidate = err as {
    code?: number;
    hasErrorLabel?: (label: string) => boolean;
    errorLabels?: string[];
  };
  if (candidate.code === 112) return true;
  if (typeof candidate.hasErrorLabel === "function") {
    if (
      candidate.hasErrorLabel("TransientTransactionError") ||
      candidate.hasErrorLabel("UnknownTransactionCommitResult")
    ) {
      return true;
    }
  }
  if (Array.isArray(candidate.errorLabels)) {
    return (
      candidate.errorLabels.includes("TransientTransactionError") ||
      candidate.errorLabels.includes("UnknownTransactionCommitResult")
    );
  }
  return false;
}

export async function withTransaction<T>(
  work: (session: ClientSession, db: Db) => Promise<T>,
  maxAttempts = 4
): Promise<T> {
  const client = await getMongoClient();
  const dbName = process.env.MONGODB_DB?.trim();
  const db = dbName ? client.db(dbName) : client.db();

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const session = client.startSession();
    try {
      let result!: T;
      await session.withTransaction(
        async () => {
          result = await work(session, db);
        },
        {
          readConcern: { level: "local" },
          writeConcern: { w: "majority" },
        }
      );
      return result;
    } catch (err) {
      lastError = err;
      if (!isRetryableTransactionError(err) || attempt === maxAttempts) {
        throw err;
      }
      const backoffMs = Math.min(25 * 2 ** (attempt - 1), 200);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    } finally {
      await session.endSession();
    }
  }
  throw lastError;
}

export function toObjectId(value: string): ObjectId | null {
  if (!ObjectId.isValid(value)) return null;
  const oid = new ObjectId(value);
  return oid.toHexString() === value.toLowerCase() ? oid : null;
}

/**
 * Checks required index presence read-only without mutating production schema.
 */
export async function checkMissingIndexes(db: Db): Promise<string[]> {
  const existingCollections = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name)
  );
  const missing: string[] = [];

  for (const spec of REQUIRED_INDEXES) {
    if (!existingCollections.has(spec.collection)) {
      for (const idx of spec.indexes) {
        missing.push(`${spec.collection}.${idx.name}`);
      }
      continue;
    }
    const existing = await db.collection(spec.collection).listIndexes().toArray();
    const names = new Set(existing.map((idx) => String(idx.name)));
    for (const idx of spec.indexes) {
      if (idx.name && !names.has(idx.name)) {
        missing.push(`${spec.collection}.${idx.name}`);
      }
    }
  }
  return missing;
}

export async function closeMongoClient(): Promise<void> {
  if (!globalThis._mongoClientPromise) return;
  const client = await globalThis._mongoClientPromise;
  globalThis._mongoClientPromise = undefined;
  await client.close();
}
