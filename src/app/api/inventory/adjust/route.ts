import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit.ts";
import {
  HttpError,
  handleRouteError,
  jsonError,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/api.ts";
import {
  toObjectId,
  withTransaction,
  type InventoryItemDoc,
  type InventoryMovementDoc,
  type SettingsDoc,
} from "@/lib/db.ts";
import { inventoryAdjustSchema } from "@/lib/schemas.ts";
import { bumpDomainRev } from "@/lib/sync.ts";

export const runtime = "nodejs";

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "inventory:adjust" });
    if (auth.error) return auth.error;

    const parsed = await parseJsonBody(req, inventoryAdjustSchema);
    if (parsed.error) return parsed.error;

    const itemId = toObjectId(parsed.data.inventoryItemId);
    if (!itemId) return jsonError(400, "Invalid inventoryItemId");

    const now = new Date();
    const result = await withTransaction(async (session, db) => {
      const movCol = db.collection<Omit<InventoryMovementDoc, "_id">>("inventoryMovements");
      if (parsed.data.idempotencyKey) {
        const existingMov = await movCol.findOne(
          { idempotencyKey: parsed.data.idempotencyKey },
          { session }
        );
        if (existingMov) {
          const item = await db
            .collection<InventoryItemDoc>("inventoryItems")
            .findOne({ _id: itemId }, { session });
          return { item, deduplicated: true };
        }
      }

      const settings = await db
        .collection<SettingsDoc>("settings")
        .findOne({ _id: "default" }, { session });
      const allowNeg = Boolean(settings?.allowNegativeStock);

      const invCol = db.collection<InventoryItemDoc>("inventoryItems");
      const before = await invCol.findOne({ _id: itemId }, { session });
      if (!before) {
        throw new HttpError(404, "Inventory item not found");
      }

      const filter =
        !allowNeg && parsed.data.delta < 0
          ? { _id: itemId, qty: { $gte: Math.abs(parsed.data.delta) } }
          : { _id: itemId };

      const after = await invCol.findOneAndUpdate(
        filter,
        { $inc: { qty: parsed.data.delta }, $set: { updatedAt: now } },
        { session, returnDocument: "after" }
      );
      if (!after) {
        throw new HttpError(
          409,
          `Insufficient stock for ${before.name}: have ${before.qty}, adjustment ${parsed.data.delta}`
        );
      }

      await movCol.insertOne(
        {
          inventoryItemId: itemId,
          delta: parsed.data.delta,
          reason: parsed.data.reason,
          ...(parsed.data.idempotencyKey
            ? { idempotencyKey: parsed.data.idempotencyKey }
            : {}),
          createdBy: auth.session.userId,
          createdAt: now,
        },
        { session }
      );

      await bumpDomainRev(db, "inventory", session);
      await recordAudit(
        db,
        {
          actorId: auth.session.userId,
          actorRole: auth.session.role,
          action: "inventory.adjusted",
          entityType: "inventoryItem",
          entityId: itemId.toHexString(),
          reason: parsed.data.note ?? parsed.data.reason,
          before: { qty: before.qty },
          after: { qty: after.qty, delta: parsed.data.delta, reason: parsed.data.reason },
        },
        session
      );

      return { item: after, deduplicated: false };
    });

    return NextResponse.json({
      deduplicated: result.deduplicated,
      item: result.item
        ? {
            id: result.item._id.toHexString(),
            name: result.item.name,
            unit: result.item.unit,
            qty: result.item.qty,
            lowStockThreshold: result.item.lowStockThreshold,
            isLowStock: result.item.qty <= result.item.lowStockThreshold,
            updatedAt: result.item.updatedAt.toISOString(),
          }
        : null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
