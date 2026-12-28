import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit.ts";
import {
  handleRouteError,
  jsonError,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/api.ts";
import { toObjectId, type OrderDoc, type TableDoc } from "@/lib/db.ts";
import { tableUpdateSchema } from "@/lib/schemas.ts";

export const runtime = "nodejs";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "settings:write" });
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const tableId = toObjectId(id);
    if (!tableId) return jsonError(400, "Invalid table id");

    const parsed = await parseJsonBody(req, tableUpdateSchema);
    if (parsed.error) return parsed.error;

    const col = auth.db.collection<TableDoc>("tables");
    const before = await col.findOne({ _id: tableId });
    if (!before) return jsonError(404, "Table not found");

    const after = await col.findOneAndUpdate(
      { _id: tableId },
      { $set: parsed.data },
      { returnDocument: "after" }
    );

    await recordAudit(auth.db, {
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "table.updated",
      entityType: "table",
      entityId: tableId.toHexString(),
      before,
      after,
    });

    return NextResponse.json({
      table: after
        ? {
            id: after._id.toHexString(),
            floorId: after.floorId.toHexString(),
            code: after.code,
            seats: after.seats,
            sortOrder: after.sortOrder,
            active: after.active,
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
    const auth = await requireApiAuth(req, { capability: "settings:write" });
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const tableId = toObjectId(id);
    if (!tableId) return jsonError(400, "Invalid table id");

    const activeOrder = await auth.db.collection<OrderDoc>("orders").findOne({
      tableId,
      kitchenStatus: { $nin: ["cancelled", "served"] },
      paymentStatus: { $in: ["unpaid", "partially_paid", "paid"] },
    });
    if (activeOrder) {
      return jsonError(409, "Cannot deactivate a table with open orders");
    }

    const res = await auth.db
      .collection<TableDoc>("tables")
      .findOneAndUpdate(
        { _id: tableId },
        { $set: { active: false } },
        { returnDocument: "after" }
      );
    if (!res) return jsonError(404, "Table not found");

    await recordAudit(auth.db, {
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "table.deactivated",
      entityType: "table",
      entityId: tableId.toHexString(),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
