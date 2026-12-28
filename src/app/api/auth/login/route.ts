import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit.ts";
import {
  ROLE_CAPABILITIES,
  consumeRateLimit,
  createSession,
  getSessionCookieHeader,
  verifyPassword,
  verifySameOrigin,
} from "@/lib/auth.ts";
import { handleRouteError, jsonError, parseJsonBody } from "@/lib/api.ts";
import { getDb, type UserDoc } from "@/lib/db.ts";
import { loginSchema } from "@/lib/schemas.ts";

export const runtime = "nodejs";

export async function POST(req: Request): Promise<NextResponse> {
  try {
    if (!verifySameOrigin(req)) {
      return jsonError(403, "Invalid request origin");
    }

    const parsed = await parseJsonBody(req, loginSchema);
    if (parsed.error) return parsed.error;

    const db = await getDb();
    const clientIp =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    const usernameNorm = parsed.data.username.toLowerCase();
    const limit = await consumeRateLimit(db, `login:${clientIp}:${usernameNorm}`, 10, 60);
    if (!limit.allowed) {
      return jsonError(429, "Too many login attempts. Please wait a minute and retry.");
    }

    const user = await db.collection<UserDoc>("users").findOne(
      { username: usernameNorm, active: true },
      { collation: { locale: "en", strength: 2 } }
    );

    if (!user) {
      return jsonError(401, "Invalid username or password");
    }

    const valid = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!valid) {
      return jsonError(401, "Invalid username or password");
    }

    const { rawToken, expiresAt } = await createSession(db, user);
    await recordAudit(db, {
      actorId: user._id,
      actorRole: user.role,
      action: "auth.login",
      entityType: "user",
      entityId: user._id.toHexString(),
    });

    const response = NextResponse.json({
      user: {
        id: user._id.toHexString(),
        username: user.username,
        name: user.name,
        role: user.role,
        forcePasswordChange: Boolean(user.forcePasswordChange),
        capabilities: ROLE_CAPABILITIES[user.role],
      },
    });
    response.headers.set("Set-Cookie", getSessionCookieHeader(rawToken, expiresAt, req));
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
