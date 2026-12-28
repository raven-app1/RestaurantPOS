import { NextResponse } from "next/server";
import type { ClientSession, Db } from "mongodb";
import type { z } from "zod";
import {
  SESSION_COOKIE_NAME,
  getSessionByToken,
  hasCapability,
  parseCookieValue,
  verifySameOrigin,
  type AuthenticatedSession,
  type Capability,
} from "./auth.ts";
import {
  getDb,
  toObjectId,
  type MenuItemDoc,
  type OrderItemDoc,
  type OrderItemModifierSnapshot,
} from "./db.ts";
import { InsufficientStockError } from "./inventory.ts";

export class HttpError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.details = details;
  }
}

export function jsonError(
  status: number,
  error: string,
  details?: unknown
): NextResponse {
  return NextResponse.json(
    details !== undefined ? { error, details } : { error },
    { status }
  );
}

export async function requireApiAuth(
  req: Request,
  options: { capability?: Capability; allowPasswordChange?: boolean } = {}
): Promise<
  { session: AuthenticatedSession; db: Db; error?: never } | { error: NextResponse; session?: never; db?: never }
> {
  if (!verifySameOrigin(req)) {
    return { error: jsonError(403, "Invalid request origin") };
  }

  const db = await getDb();
  const rawToken = parseCookieValue(req.headers.get("cookie"), SESSION_COOKIE_NAME);
  const session = await getSessionByToken(db, rawToken);
  if (!session) {
    return { error: jsonError(401, "Authentication required") };
  }

  if (session.forcePasswordChange && !options.allowPasswordChange) {
    return { error: jsonError(403, "Password change required before continuing") };
  }

  if (options.capability && !hasCapability(session.role, options.capability)) {
    return { error: jsonError(403, "Insufficient permissions") };
  }

  return { session, db };
}

export async function parseJsonBody<T>(
  req: Request,
  schema: z.ZodType<T>
): Promise<{ data: T; error?: never } | { error: NextResponse; data?: never }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { error: jsonError(400, "Invalid JSON request body") };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      error: jsonError(
        400,
        "Validation failed",
        parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        }))
      ),
    };
  }
  return { data: parsed.data };
}

export function handleRouteError(err: unknown): NextResponse {
  if (err instanceof InsufficientStockError) {
    return NextResponse.json(
      {
        error: err.message,
        inventoryItemId: err.inventoryItemId,
        itemName: err.itemName,
        needed: err.needed,
        available: err.available,
      },
      { status: 409 }
    );
  }
  if (err instanceof HttpError) {
    return jsonError(err.status, err.message, err.details);
  }
  if (err && typeof err === "object" && (err as { code?: number }).code === 11000) {
    return jsonError(409, "Resource conflict: duplicate key");
  }
  console.error("API error:", err);
  return jsonError(500, "Internal server error");
}

export interface ClientOrderItemInput {
  menuItemId: string;
  qty: number;
  modifierIds: string[];
  note: string;
}

/**
 * Authoritatively resolves menu items and modifiers from MongoDB, ignoring any client-supplied prices.
 */
export async function repriceOrderItems(params: {
  db: Db;
  rawItems: readonly ClientOrderItemInput[];
  kitchenBatch: number;
  sentAt?: Date;
  session?: ClientSession;
}): Promise<{ items: OrderItemDoc[]; prepEtaMinutes: number }> {
  const menuObjectIds = params.rawItems.map((item) => {
    const oid = toObjectId(item.menuItemId);
    if (!oid) {
      throw new HttpError(400, `Invalid menuItemId: ${item.menuItemId}`);
    }
    return oid;
  });

  const uniqueHex = [...new Set(menuObjectIds.map((id) => id.toHexString()))];
  const uniqueIds = uniqueHex.map((hex) => menuObjectIds.find((id) => id.toHexString() === hex)!);

  const menuDocs = await params.db
    .collection<MenuItemDoc>("menuItems")
    .find({ _id: { $in: uniqueIds } }, { session: params.session })
    .toArray();
  const menuMap = new Map<string, MenuItemDoc>();
  for (const doc of menuDocs) {
    menuMap.set(doc._id.toHexString(), doc);
  }

  const pricedItems: OrderItemDoc[] = [];
  let maxPrep = 0;

  for (let i = 0; i < params.rawItems.length; i++) {
    const raw = params.rawItems[i]!;
    const oid = menuObjectIds[i]!;
    const menuItem = menuMap.get(oid.toHexString());
    if (!menuItem) {
      throw new HttpError(404, `Menu item not found: ${raw.menuItemId}`);
    }
    if (!menuItem.isAvailable) {
      throw new HttpError(409, `Item is currently unavailable (86'd): ${menuItem.name}`);
    }

    const modMap = new Map(menuItem.modifiers.map((m) => [m.id, m]));
    const uniqueModIds = [...new Set(raw.modifierIds)];
    const chosenModifiers: OrderItemModifierSnapshot[] = [];
    for (const modId of uniqueModIds) {
      const mod = modMap.get(modId);
      if (!mod) {
        throw new HttpError(400, `Unknown modifier "${modId}" for ${menuItem.name}`);
      }
      chosenModifiers.push({
        id: mod.id,
        name: mod.name,
        priceDeltaCents: mod.priceDeltaCents,
      });
    }

    for (const mod of menuItem.modifiers) {
      if (mod.required && !uniqueModIds.includes(mod.id)) {
        throw new HttpError(400, `Required modifier "${mod.name}" missing for ${menuItem.name}`);
      }
    }

    maxPrep = Math.max(maxPrep, menuItem.prepMinutes || 10);
    pricedItems.push({
      menuItemId: menuItem._id,
      name: menuItem.name,
      unitPriceCents: menuItem.priceCents,
      qty: raw.qty,
      modifiers: chosenModifiers,
      note: raw.note,
      kitchenBatch: params.kitchenBatch,
      ...(params.sentAt ? { sentAt: params.sentAt } : {}),
    });
  }

  return { items: pricedItems, prepEtaMinutes: maxPrep || 10 };
}

export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ t: createdAt.toISOString(), id })).toString("base64url");
}

export function decodeCursor(raw: string | null): { createdAt: Date; id: string } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as {
      t?: string;
      id?: string;
    };
    if (!parsed.t || !parsed.id) return null;
    const date = new Date(parsed.t);
    if (Number.isNaN(date.getTime())) return null;
    return { createdAt: date, id: parsed.id };
  } catch {
    return null;
  }
}

export function parseCsvCell(value: string | number): string {
  const str = String(value);
  // Neutralize spreadsheet formula injection when exporting CSV.
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
