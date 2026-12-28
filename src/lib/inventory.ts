import type { ClientSession, Db, ObjectId } from "mongodb";
import type {
  InventoryItemDoc,
  InventoryMovementDoc,
  MenuItemDoc,
  OrderDoc,
  OrderItemDoc,
} from "./db.ts";

export class InsufficientStockError extends Error {
  readonly status = 409;
  readonly inventoryItemId: string;
  readonly itemName: string;
  readonly needed: number;
  readonly available: number;

  constructor(params: {
    inventoryItemId: string;
    itemName: string;
    needed: number;
    available: number;
  }) {
    super(
      `Insufficient stock for ${params.itemName}: need ${params.needed}, have ${params.available}`
    );
    this.name = "InsufficientStockError";
    this.inventoryItemId = params.inventoryItemId;
    this.itemName = params.itemName;
    this.needed = params.needed;
    this.available = params.available;
  }
}

export interface AggregatedIngredientNeed {
  inventoryItemId: ObjectId;
  qty: number;
}

export async function aggregateRecipeNeeds(
  db: Db,
  items: readonly Pick<OrderItemDoc, "menuItemId" | "qty">[],
  session?: ClientSession
): Promise<AggregatedIngredientNeed[]> {
  if (items.length === 0) return [];
  const menuIds = [...new Set(items.map((i) => i.menuItemId.toHexString()))].map(
    (hex) => items.find((i) => i.menuItemId.toHexString() === hex)!.menuItemId
  );
  const menuDocs = await db
    .collection<MenuItemDoc>("menuItems")
    .find({ _id: { $in: menuIds } }, { projection: { recipe: 1 }, session })
    .toArray();
  const recipeByMenuId = new Map<string, MenuItemDoc["recipe"]>();
  for (const doc of menuDocs) {
    recipeByMenuId.set(doc._id.toHexString(), doc.recipe ?? []);
  }

  const totals = new Map<string, { id: ObjectId; qty: number }>();
  for (const item of items) {
    const recipe = recipeByMenuId.get(item.menuItemId.toHexString()) ?? [];
    for (const ingredient of recipe) {
      const key = ingredient.inventoryItemId.toHexString();
      const addQty = ingredient.qty * item.qty;
      const existing = totals.get(key);
      if (existing) {
        existing.qty += addQty;
      } else {
        totals.set(key, { id: ingredient.inventoryItemId, qty: addQty });
      }
    }
  }

  return [...totals.values()].map((entry) => ({
    inventoryItemId: entry.id,
    qty: entry.qty,
  }));
}

/**
 * Deducts aggregated recipe needs for a single kitchen batch inside an active transaction.
 * Uses idempotencyKey `${orderId}:batch:${kitchenBatch}:${inventoryItemId}` to prevent double deduction.
 */
export async function deductBatchInventory(params: {
  db: Db;
  session: ClientSession;
  orderId: ObjectId;
  kitchenBatch: number;
  items: readonly Pick<OrderItemDoc, "menuItemId" | "qty">[];
  allowNegativeStock: boolean;
  actorId: ObjectId;
  now: Date;
}): Promise<number> {
  const needs = await aggregateRecipeNeeds(params.db, params.items, params.session);
  if (needs.length === 0) return 0;

  const invCol = params.db.collection<InventoryItemDoc>("inventoryItems");
  const movCol = params.db.collection<Omit<InventoryMovementDoc, "_id">>("inventoryMovements");
  let deductedCount = 0;

  for (const need of needs) {
    const idempotencyKey = `${params.orderId.toHexString()}:batch:${params.kitchenBatch}:${need.inventoryItemId.toHexString()}`;
    const existingMov = await movCol.findOne(
      { idempotencyKey },
      { projection: { _id: 1 }, session: params.session }
    );
    if (existingMov) continue;

    const filter = params.allowNegativeStock
      ? { _id: need.inventoryItemId }
      : { _id: need.inventoryItemId, qty: { $gte: need.qty } };

    const updated = await invCol.findOneAndUpdate(
      filter,
      {
        $inc: { qty: -need.qty },
        $set: { updatedAt: params.now },
      },
      { session: params.session, returnDocument: "after" }
    );

    if (!updated) {
      const current = await invCol.findOne(
        { _id: need.inventoryItemId },
        { projection: { name: 1, qty: 1 }, session: params.session }
      );
      throw new InsufficientStockError({
        inventoryItemId: need.inventoryItemId.toHexString(),
        itemName: current?.name ?? "Ingredient",
        needed: need.qty,
        available: current?.qty ?? 0,
      });
    }

    await movCol.insertOne(
      {
        inventoryItemId: need.inventoryItemId,
        delta: -need.qty,
        reason: "sale",
        orderId: params.orderId,
        idempotencyKey,
        createdBy: params.actorId,
        createdAt: params.now,
      },
      { session: params.session }
    );
    deductedCount += 1;
  }

  return deductedCount;
}

/**
 * Restocks or logs waste for previously deducted order batches.
 * Waste uses delta: 0 so summing inventoryMovements.delta reconciles accurately with inventoryItems.qty.
 */
export async function recordOrderInventoryReversal(params: {
  db: Db;
  session: ClientSession;
  order: Pick<OrderDoc, "_id" | "items" | "stockDeductedBatches">;
  restock: boolean;
  keyPrefix: string;
  actorId: ObjectId;
  now: Date;
}): Promise<number> {
  const deductedSet = new Set(params.order.stockDeductedBatches ?? []);
  if (deductedSet.size === 0) return 0;

  const deductedItems = params.order.items.filter((item) =>
    deductedSet.has(item.kitchenBatch)
  );
  const needs = await aggregateRecipeNeeds(params.db, deductedItems, params.session);
  if (needs.length === 0) return 0;

  const invCol = params.db.collection<InventoryItemDoc>("inventoryItems");
  const movCol = params.db.collection<Omit<InventoryMovementDoc, "_id">>("inventoryMovements");
  let written = 0;

  for (const need of needs) {
    const idempotencyKey = `${params.order._id.toHexString()}:${params.keyPrefix}:${need.inventoryItemId.toHexString()}`;
    const existingMov = await movCol.findOne(
      { idempotencyKey },
      { projection: { _id: 1 }, session: params.session }
    );
    if (existingMov) continue;

    if (params.restock) {
      await invCol.updateOne(
        { _id: need.inventoryItemId },
        {
          $inc: { qty: need.qty },
          $set: { updatedAt: params.now },
        },
        { session: params.session }
      );
      await movCol.insertOne(
        {
          inventoryItemId: need.inventoryItemId,
          delta: need.qty,
          reason: "restock",
          orderId: params.order._id,
          idempotencyKey,
          createdBy: params.actorId,
          createdAt: params.now,
        },
        { session: params.session }
      );
    } else {
      await movCol.insertOne(
        {
          inventoryItemId: need.inventoryItemId,
          delta: 0,
          reason: "waste",
          orderId: params.order._id,
          idempotencyKey,
          createdBy: params.actorId,
          createdAt: params.now,
        },
        { session: params.session }
      );
    }
    written += 1;
  }

  return written;
}
