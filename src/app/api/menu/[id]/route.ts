import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit.ts";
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
import { menuItemPatchSchema } from "@/lib/schemas.ts";
import { bumpDomainRev } from "@/lib/sync.ts";

export const runtime = "nodejs";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "menu:write" });
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const menuId = toObjectId(id);
    if (!menuId) return jsonError(400, "Invalid menu item id");

    const parsed = await parseJsonBody(req, menuItemPatchSchema);
    if (parsed.error) return parsed.error;

    const col = auth.db.collection<MenuItemDoc>("menuItems");
    const before = await col.findOne({ _id: menuId });
    if (!before) return jsonError(404, "Menu item not found");

    const update: Record<string, unknown> = { updatedAt: new Date() };
    const unset: Record<string, "" > = {};

    if (parsed.data.categoryId !== undefined) {
      const catId = toObjectId(parsed.data.categoryId);
      if (!catId) return jsonError(400, "Invalid categoryId");
      const cat = await auth.db.collection<CategoryDoc>("categories").findOne({ _id: catId });
      if (!cat) return jsonError(404, "Category not found");
      update.categoryId = catId;
    }
    if (parsed.data.name !== undefined) update.name = parsed.data.name;
    if (parsed.data.priceCents !== undefined) update.priceCents = parsed.data.priceCents;
    if (parsed.data.prepMinutes !== undefined) update.prepMinutes = parsed.data.prepMinutes;
    if (parsed.data.isAvailable !== undefined) update.isAvailable = parsed.data.isAvailable;
    if (parsed.data.modifiers !== undefined) update.modifiers = parsed.data.modifiers;
    if (parsed.data.sku !== undefined) {
      const sku = parsed.data.sku.trim();
      if (sku) update.sku = sku;
      else unset.sku = "";
    }
    if (parsed.data.imageUrl !== undefined) {
      const img = parsed.data.imageUrl.trim();
      if (img) update.imageUrl = img;
      else unset.imageUrl = "";
    }
    if (parsed.data.recipe !== undefined) {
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
      update.recipe = recipeDocs;
    }

    const after = await col.findOneAndUpdate(
      { _id: menuId },
      {
        $set: update,
        ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
      },
      { returnDocument: "after" }
    );

    await bumpDomainRev(auth.db, "menu");
    await recordAudit(auth.db, {
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "menu.updated",
      entityType: "menuItem",
      entityId: menuId.toHexString(),
      before: { name: before.name, priceCents: before.priceCents, isAvailable: before.isAvailable },
      after: after
        ? { name: after.name, priceCents: after.priceCents, isAvailable: after.isAvailable }
        : null,
    });

    return NextResponse.json({
      item: after
        ? {
            id: after._id.toHexString(),
            categoryId: after.categoryId.toHexString(),
            sku: after.sku,
            name: after.name,
            priceCents: after.priceCents,
            prepMinutes: after.prepMinutes,
            imageUrl: after.imageUrl,
            modifiers: after.modifiers,
            isAvailable: after.isAvailable,
            recipe: (after.recipe ?? []).map((r) => ({
              inventoryItemId: r.inventoryItemId.toHexString(),
              qty: r.qty,
            })),
          }
        : null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "menu:write" });
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const menuId = toObjectId(id);
    if (!menuId) return jsonError(400, "Invalid menu item id");

    const deleted = await auth.db
      .collection<MenuItemDoc>("menuItems")
      .findOneAndDelete({ _id: menuId });
    if (!deleted) return jsonError(404, "Menu item not found");

    await bumpDomainRev(auth.db, "menu");
    await recordAudit(auth.db, {
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "menu.deleted",
      entityType: "menuItem",
      entityId: menuId.toHexString(),
      before: { name: deleted.name, sku: deleted.sku },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
