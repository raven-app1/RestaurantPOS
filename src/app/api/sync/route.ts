import { NextResponse } from "next/server";
import { handleRouteError, requireApiAuth } from "@/lib/api.ts";
import { getSyncSnapshot } from "@/lib/sync.ts";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req);
    if (auth.error) return auth.error;

    const snapshot = await getSyncSnapshot(auth.db);
    const ifNoneMatch = req.headers.get("if-none-match")?.trim();
    const matchesEtag =
      ifNoneMatch === snapshot.etag ||
      ifNoneMatch === `W/${snapshot.etag}`;

    if (matchesEtag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: snapshot.etag,
          "Cache-Control": "no-store",
        },
      });
    }

    const url = new URL(req.url);
    const clientOrdersRev = Number(url.searchParams.get("ordersRev") ?? "-1");
    const clientMenuRev = Number(url.searchParams.get("menuRev") ?? "-1");
    const clientInvRev = Number(url.searchParams.get("inventoryRev") ?? "-1");

    return NextResponse.json(
      {
        ordersRev: snapshot.orders,
        menuRev: snapshot.menu,
        inventoryRev: snapshot.inventory,
        changed: {
          orders: snapshot.orders !== clientOrdersRev,
          menu: snapshot.menu !== clientMenuRev,
          inventory: snapshot.inventory !== clientInvRev,
        },
      },
      {
        headers: {
          ETag: snapshot.etag,
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
