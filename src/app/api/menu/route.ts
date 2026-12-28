import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { recordAudit } from "@/lib/audit.ts";
import { hasCapability } from "@/lib/auth.ts";
import {
  handleRouteError,
  jsonError,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/api.ts";
import {
  toObjectId,
  type CategoryDoc,
  type InventoryItemDoc,
  type MenuItemDoc,
} from "@/lib/db.ts";
import { menuItemSchema } from "@/lib/schemas.ts";
import { bumpDomainRev, getSyncSnapshot } from "@/lib/sync.ts";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req);
    if (auth.error) return auth.error;

    const url = new URL(req.url);
    const wantsRecipes =
      url.searchParams.get("includeRecipes") === "1" &&
      hasCapability(auth.session.role, "menu:write");
    const onlyAvailable = url.searchParams.get("availableOnly") === "1";

    const [sync, categories, items] = await Promise.all([
      getSyncSnapshot(auth.db),
      auth.db
        .collection<CategoryDoc>("categories")
        .find({ active: true })
        .sort({ sortOrder: 1 })
        .toArray(),
      auth.db
        .collection<MenuItemDoc>("menuItems")
        .find(
          onlyAvailable ? { isAvailable: true } : {},
          // Exclude recipe[] from POS projection by default to shrink payload and hide BOM costs.
          wantsRecipes ? undefined : { projection: { recipe: 0 } }
        )
        .sort({ name: 1 })
        .toArray(),
    ]);

    return NextResponse.json({
      menuRev: sync.menu,
      categories: categories.map((c) => ({
        id: c._id.toHexString(),
        name: c.name,
        sortOrder: c.sortOrder,
      })),
      items: items.map((m) => ({
        id: m._id.toHexString(),
        categoryId: m.categoryId.toHexString(),
        sku: m.sku,
        name: m.name,
        priceCents: m.priceCents,
        prepMinutes: m.prepMinutes,
        imageUrl: m.imageUrl,
        modifiers: m.modifiers,
        isAvailable: m.isAvailable,
        ...(wantsRecipes
          ? {
              recipe: (m.recipe ?? []).map((r) => ({
                inventoryItemId: r.inventoryItemId.toHexString(),
                qty: r.qty,
              })),
            }
          : {}),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "menu:write" });
    if (auth.error) return auth.error;

    const parsed = await parseJsonBody(req, menuItemSchema);
    if (parsed.error) return parsed.error;

    const categoryId = toObjectId(parsed.data.categoryId);
    if (!categoryId) return jsonError(400, "Invalid categoryId");
    const cat = await auth.db.collection<CategoryDoc>("categories").findOne({ _id: categoryId });
    if (!cat) return jsonError(404, "Category not found");

    const recipeDocs: MenuItemDoc["recipe"] = [];
    for (const r of parsed.data.recipe) {
      const invId = toObjectId(r.inventoryItemId);
      if (!invId) return jsonError(400, `Invalid inventoryItemId: ${r.inventoryItemId}`);
      const inv = await auth.db
        .collection<InventoryItemDoc>("inventoryItems")
        .findOne({ _id: invId }, { projection: { _id: 1 } });
      if (!inv) return jsonError(404, `Inventory item not found: ${r.inventoryItemId}`);
      recipeDocs.push({ inventoryItemId: invId, qty: r.qty });
    }

    const id = new ObjectId();
    const now = new Date();
    const sku = parsed.data.sku?.trim() || undefined;
    const doc: MenuItemDoc = {
      _id: id,
      categoryId,
      ...(sku ? { sku } : {}),
      name: parsed.data.name,
      priceCents: parsed.data.priceCents,
      prepMinutes: parsed.data.prepMinutes,
      ...(parsed.data.imageUrl ? { imageUrl: parsed.data.imageUrl } : {}),
      modifiers: parsed.data.modifiers,
      recipe: recipeDocs,
      isAvailable: parsed.data.isAvailable,
      updatedAt: now,
    };

    await auth.db.collection<MenuItemDoc>("menuItems").insertOne(doc);
    await bumpDomainRev(auth.db, "menu");
    await recordAudit(auth.db, {
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "menu.created",
      entityType: "menuItem",
      entityId: id.toHexString(),
      after: { name: doc.name, priceCents: doc.priceCents, isAvailable: doc.isAvailable },
    });

    return NextResponse.json(
      {
        item: {
          id: id.toHexString(),
          categoryId: categoryId.toHexString(),
          sku: doc.sku,
          name: doc.name,
          priceCents: doc.priceCents,
          prepMinutes: doc.prepMinutes,
          imageUrl: doc.imageUrl,
          modifiers: doc.modifiers,
          isAvailable: doc.isAvailable,
          recipe: recipeDocs.map((r) => ({
            inventoryItemId: r.inventoryItemId.toHexString(),
            qty: r.qty,
          })),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
