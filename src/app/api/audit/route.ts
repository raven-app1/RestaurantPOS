import { NextResponse } from "next/server";
import {
  decodeCursor,
  encodeCursor,
  handleRouteError,
  requireApiAuth,
} from "@/lib/api.ts";
import { toObjectId, type AuditEventDoc } from "@/lib/db.ts";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "audit:read" });
    if (auth.error) return auth.error;

    const url = new URL(req.url);
    const limitParam = Number(url.searchParams.get("limit") ?? "30");
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(Math.floor(limitParam), 1), 50)
      : 30;

    const filter: Record<string, unknown> = {};
    const entityType = url.searchParams.get("entityType")?.trim();
    const entityId = url.searchParams.get("entityId")?.trim();
    const action = url.searchParams.get("action")?.trim();
    if (entityType) filter.entityType = entityType;
    if (entityId) filter.entityId = entityId;
    if (action) filter.action = action;

    const cursor = decodeCursor(url.searchParams.get("cursor"));
    if (cursor) {
      const oid = toObjectId(cursor.id);
      if (oid) {
        filter.$or = [
          { createdAt: { $lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, _id: { $lt: oid } },
        ];
      }
    }

    const rows = await auth.db
      .collection<AuditEventDoc>("auditEvents")
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .toArray();

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];

    return NextResponse.json({
      events: page.map((e) => ({
        id: e._id.toHexString(),
        actorId: e.actorId.toHexString(),
        actorRole: e.actorRole,
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId,
        reason: e.reason,
        before: e.before,
        after: e.after,
        createdAt: e.createdAt.toISOString(),
      })),
      nextCursor:
        hasMore && last ? encodeCursor(last.createdAt, last._id.toHexString()) : null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
