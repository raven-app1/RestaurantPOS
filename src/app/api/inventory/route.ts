import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { recordAudit } from "@/lib/audit.ts";
import {
  handleRouteError,
  jsonError,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/api.ts";
import type { InventoryItemDoc, InventoryMovementDoc } from "@/lib/db.ts";
import { inventoryItemSchema } from "@/lib/schemas.ts";
import { bumpDomainRev } from "@/lib/sync.ts";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req);
    if (auth.error) return auth.error;

    const url = new URL(req.url);
    const includeMovements = url.searchParams.get("includeMovements") === "1";

    const items = await auth.db
      .collection<InventoryItemDoc>("inventoryItems")
      .find({})
      .sort({ name: 1 })
      .toArray();

    let movements: Array<Record<string, unknown>> = [];
    if (includeMovements) {
      const movDocs = await auth.db
        .collection<InventoryMovementDoc>("inventoryMovements")
        .find({})
        .sort({ createdAt: -1 })
        .limit(50)
        .toArray();
      movements = movDocs.map((m) => ({
        id: m._id.toHexString(),
        inventoryItemId: m.inventoryItemId.toHexString(),
        delta: m.delta,
        reason: m.reason,
        orderId: m.orderId?.toHexString(),
        idempotencyKey: m.idempotencyKey,
        createdBy: m.createdBy.toHexString(),
        createdAt: m.createdAt.toISOString(),
      }));
    }

    return NextResponse.json({
      items: items.map((i) => ({
        id: i._id.toHexString(),
        sku: i.sku,
        name: i.name,
        unit: i.unit,
        qty: i.qty,
        lowStockThreshold: i.lowStockThreshold,
        costCents: i.costCents,
        isLowStock: i.qty <= i.lowStockThreshold,
        updatedAt: i.updatedAt.toISOString(),
      })),
      ...(includeMovements ? { movements } : {}),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "inventory:adjust" });
    if (auth.error) return auth.error;

    const parsed = await parseJsonBody(req, inventoryItemSchema);
    if (parsed.error) return parsed.error;

    const id = new ObjectId();
    const now = new Date();
    const sku = parsed.data.sku?.trim() || undefined;
    const doc: InventoryItemDoc = {
      _id: id,
      ...(sku ? { sku } : {}),
      name: parsed.data.name,
      unit: parsed.data.unit,
      qty: parsed.data.qty,
      lowStockThreshold: parsed.data.lowStockThreshold,
      costCents: parsed.data.costCents,
      updatedAt: now,
    };

    await auth.db.collection<InventoryItemDoc>("inventoryItems").insertOne(doc);
    if (doc.qty > 0) {
      await auth.db.collection<Omit<InventoryMovementDoc, "_id">>("inventoryMovements").insertOne({
        inventoryItemId: id,
        delta: doc.qty,
        reason: "restock",
        createdBy: auth.session.userId,
        createdAt: now,
      });
    }
    await bumpDomainRev(auth.db, "inventory");
    await recordAudit(auth.db, {
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "inventory.created",
      entityType: "inventoryItem",
      entityId: id.toHexString(),
      after: { name: doc.name, unit: doc.unit, qty: doc.qty },
    });

    return NextResponse.json(
      {
        item: {
          id: id.toHexString(),
          sku: doc.sku,
          name: doc.name,
          unit: doc.unit,
          qty: doc.qty,
          lowStockThreshold: doc.lowStockThreshold,
          costCents: doc.costCents,
          isLowStock: doc.qty <= doc.lowStockThreshold,
          updatedAt: now.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      (err as { code?: number }).code === 11000
    ) {
      return jsonError(409, "Inventory SKU already exists");
    }
    return handleRouteError(err);
  }
}
