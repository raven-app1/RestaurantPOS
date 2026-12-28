import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { recordAudit } from "@/lib/audit.ts";
import {
  handleRouteError,
  jsonError,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/api.ts";
import {
  toObjectId,
  type FloorDoc,
  type OrderDoc,
  type TableDoc,
} from "@/lib/db.ts";
import { tableCreateSchema } from "@/lib/schemas.ts";
import { deriveTableStatus } from "@/lib/status.ts";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req);
    if (auth.error) return auth.error;

    const url = new URL(req.url);
    const includeInactive = url.searchParams.get("includeInactive") === "1";

    const [floors, tables, openOrders] = await Promise.all([
      auth.db
        .collection<FloorDoc>("floors")
        .find({})
        .sort({ sortOrder: 1 })
        .toArray(),
      auth.db
        .collection<TableDoc>("tables")
        .find(includeInactive ? {} : { active: true })
        .sort({ sortOrder: 1, code: 1 })
        .toArray(),
      auth.db
        .collection<OrderDoc>("orders")
        .find(
          {
            tableId: { $exists: true },
            kitchenStatus: { $ne: "cancelled" },
            paymentStatus: { $in: ["unpaid", "partially_paid", "paid"] },
          },
          {
            projection: {
              tableId: 1,
              orderNumber: 1,
              type: 1,
              kitchenStatus: 1,
              paymentStatus: 1,
              totalCents: 1,
              paidCents: 1,
              createdAt: 1,
            },
          }
        )
        .toArray(),
    ]);

    const ordersByTable = new Map<string, OrderDoc[]>();
    for (const order of openOrders) {
      if (!order.tableId) continue;
      // Ignore fully served and paid orders when listing active floor state.
      if (order.kitchenStatus === "served" && order.paymentStatus === "paid") continue;
      const key = order.tableId.toHexString();
      const bucket = ordersByTable.get(key) ?? [];
      bucket.push(order);
      ordersByTable.set(key, bucket);
    }

    return NextResponse.json({
      floors: floors.map((f) => ({
        id: f._id.toHexString(),
        name: f.name,
        sortOrder: f.sortOrder,
      })),
      tables: tables.map((t) => {
        const activeOrders = ordersByTable.get(t._id.toHexString()) ?? [];
        return {
          id: t._id.toHexString(),
          floorId: t.floorId.toHexString(),
          code: t.code,
          seats: t.seats,
          sortOrder: t.sortOrder,
          active: t.active,
          status: deriveTableStatus(activeOrders),
          activeOrders: activeOrders.map((o) => ({
            id: o._id.toHexString(),
            orderNumber: o.orderNumber,
            kitchenStatus: o.kitchenStatus,
            paymentStatus: o.paymentStatus,
            totalCents: o.totalCents,
            paidCents: o.paidCents,
            createdAt: o.createdAt.toISOString(),
          })),
        };
      }),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "settings:write" });
    if (auth.error) return auth.error;

    const parsed = await parseJsonBody(req, tableCreateSchema);
    if (parsed.error) return parsed.error;

    const floorId = toObjectId(parsed.data.floorId);
    if (!floorId) return jsonError(400, "Invalid floorId");

    const floor = await auth.db.collection<FloorDoc>("floors").findOne({ _id: floorId });
    if (!floor) return jsonError(404, "Floor not found");

    const id = new ObjectId();
    const sortOrder =
      parsed.data.sortOrder ??
      (await auth.db.collection<TableDoc>("tables").countDocuments({ floorId })) + 1;

    await auth.db.collection<TableDoc>("tables").insertOne({
      _id: id,
      floorId,
      code: parsed.data.code,
      seats: parsed.data.seats,
      sortOrder,
      active: true,
    });

    await recordAudit(auth.db, {
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "table.created",
      entityType: "table",
      entityId: id.toHexString(),
      after: { code: parsed.data.code, seats: parsed.data.seats, floorId: floorId.toHexString() },
    });

    return NextResponse.json(
      {
        table: {
          id: id.toHexString(),
          floorId: floorId.toHexString(),
          code: parsed.data.code,
          seats: parsed.data.seats,
          sortOrder,
          active: true,
          status: "available",
          activeOrders: [],
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
