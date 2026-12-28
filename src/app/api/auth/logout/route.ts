import { NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  clearSessionCookieHeader,
  hashSessionToken,
  parseCookieValue,
  verifySameOrigin,
} from "@/lib/auth.ts";
import { handleRouteError, jsonError } from "@/lib/api.ts";
import { getDb, type SessionDoc } from "@/lib/db.ts";

export const runtime = "nodejs";

export async function POST(req: Request): Promise<NextResponse> {
  try {
    if (!verifySameOrigin(req)) {
      return jsonError(403, "Invalid request origin");
    }
    const rawToken = parseCookieValue(req.headers.get("cookie"), SESSION_COOKIE_NAME);
    if (rawToken) {
      const db = await getDb();
      await db
        .collection<SessionDoc>("sessions")
        .deleteOne({ tokenHash: hashSessionToken(rawToken) });
    }
    const response = NextResponse.json({ ok: true });
    response.headers.set("Set-Cookie", clearSessionCookieHeader(req));
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
