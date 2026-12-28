import { z } from "zod";

const safeImageUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (val) => {
      if (!val) return true;
      if (val.startsWith("/") && !val.startsWith("//")) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
      } catch {
        return false;
      }
    },
    { message: "Image URL must be a relative path or http/https URL (no data URLs)" }
  );

export const roleSchema = z.enum(["admin", "manager", "cashier", "waiter", "kitchen"]);

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

export const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, "Username may contain letters, numbers, dot, dash, underscore"),
  name: z.string().trim().min(1).max(80),
  role: roleSchema,
});

export const userActionSchema = z.object({
  userId: z.string().min(1),
  action: z.enum(["reset_password", "deactivate", "activate"]),
});

export const updateSettingsSchema = z.object({
  name: z.string().trim().min(1).max(80),
  currency: z.string().trim().length(3).toUpperCase(),
  taxBps: z.number().int().min(0).max(5000),
  taxInclusive: z.boolean(),
  discountBeforeTax: z.boolean(),
  serviceChargeBps: z.number().int().min(0).max(5000),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine(
      (tz) => {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      },
      { message: "Invalid IANA timezone" }
    ),
  allowNegativeStock: z.boolean(),
  receiptFooter: z.string().trim().max(240),
});

export const tableCreateSchema = z.object({
  floorId: z.string().min(1),
  code: z.string().trim().min(1).max(16).toUpperCase(),
  seats: z.number().int().min(1).max(30),
  sortOrder: z.number().int().min(0).max(999).optional(),
});

export const tableUpdateSchema = z.object({
  code: z.string().trim().min(1).max(16).toUpperCase().optional(),
  seats: z.number().int().min(1).max(30).optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  active: z.boolean().optional(),
});

export const modifierSchema = z.object({
  id: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(60),
  priceDeltaCents: z.number().int().min(-100000).max(100000),
  required: z.boolean().optional(),
  maxSelect: z.number().int().min(1).max(10).optional(),
});

export const recipeIngredientSchema = z.object({
  inventoryItemId: z.string().min(1),
  qty: z.number().int().min(1).max(1000000),
});

export const menuItemSchema = z.object({
  categoryId: z.string().min(1),
  sku: z.string().trim().max(40).optional(),
  name: z.string().trim().min(1).max(80),
  priceCents: z.number().int().min(0).max(10000000),
  prepMinutes: z.number().int().min(1).max(240),
  imageUrl: safeImageUrlSchema.optional(),
  modifiers: z.array(modifierSchema).max(30).default([]),
  recipe: z.array(recipeIngredientSchema).max(40).default([]),
  isAvailable: z.boolean().default(true),
});

export const menuItemPatchSchema = menuItemSchema.partial();

export const inventoryItemSchema = z.object({
  sku: z.string().trim().max(40).optional(),
  name: z.string().trim().min(1).max(80),
  unit: z.enum(["g", "ml", "pcs"]),
  qty: z.number().int().min(0).max(100000000),
  lowStockThreshold: z.number().int().min(0).max(100000000),
  costCents: z.number().int().min(0).max(100000000),
});

export const inventoryAdjustSchema = z.object({
  inventoryItemId: z.string().min(1),
  delta: z.number().int().refine((v) => v !== 0, "Delta cannot be zero"),
  reason: z.enum(["restock", "waste", "adjust"]),
  idempotencyKey: z.string().trim().min(1).max(120).optional(),
  note: z.string().trim().max(200).optional(),
});

export const orderItemInputSchema = z.object({
  menuItemId: z.string().min(1),
  qty: z.number().int().min(1).max(99),
  modifierIds: z.array(z.string().min(1).max(40)).max(20).default([]),
  note: z.string().trim().max(200).default(""),
});

export const customerSnapshotSchema = z.object({
  name: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(200).optional(),
});

export const createOrderSchema = z.object({
  clientOrderId: z.string().trim().min(1).max(120).optional(),
  type: z.enum(["dine_in", "takeaway", "delivery"]),
  tableId: z.string().min(1).optional(),
  guests: z.number().int().min(1).max(40).optional(),
  customer: customerSnapshotSchema.optional(),
  hold: z.boolean().default(false),
  discountCents: z.number().int().min(0).max(10000000).default(0),
  items: z.array(orderItemInputSchema).min(1).max(100),
});

export const addOrderItemsSchema = z.object({
  discountCents: z.number().int().min(0).max(10000000).optional(),
  items: z.array(orderItemInputSchema).min(1).max(100),
});

export const orderStatusSchema = z.object({
  status: z.enum(["new", "preparing", "ready", "served", "cancelled"]),
  reason: z.string().trim().max(240).optional(),
  restock: z.boolean().optional(),
});

export const paymentSchema = z.object({
  clientPaymentId: z.string().trim().min(1).max(120).optional(),
  method: z.enum(["cash", "card", "upi", "wallet"]),
  amountCents: z.number().int().min(1).max(100000000),
  tenderedCents: z.number().int().min(1).max(100000000).optional(),
  ref: z.string().trim().max(80).optional(),
});

export const refundSchema = z.object({
  paymentId: z.string().min(1),
  amountCents: z.number().int().min(1).max(100000000),
  reason: z.string().trim().min(1).max(240),
  restock: z.boolean().optional(),
  clientPaymentId: z.string().trim().min(1).max(120).optional(),
});
