import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit.ts";
import { hashPassword, verifyPassword } from "@/lib/auth.ts";
import {
  handleRouteError,
  jsonError,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/api.ts";
import type { SessionDoc, UserDoc } from "@/lib/db.ts";
import { changePasswordSchema } from "@/lib/schemas.ts";

export const runtime = "nodejs";

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { allowPasswordChange: true });
    if (auth.error) return auth.error;

    const parsed = await parseJsonBody(req, changePasswordSchema);
    if (parsed.error) return parsed.error;

    if (parsed.data.currentPassword === parsed.data.newPassword) {
      return jsonError(400, "New password must differ from current password");
    }

    const user = await auth.db
      .collection<UserDoc>("users")
      .findOne({ _id: auth.session.userId, active: true });
    if (!user) {
      return jsonError(401, "Account not found or inactive");
    }

    const valid = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
    if (!valid) {
      return jsonError(401, "Current password is incorrect");
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    await auth.db.collection<UserDoc>("users").updateOne(
      { _id: user._id },
      { $set: { passwordHash: newHash, forcePasswordChange: false } }
    );

    // Revoke other active sessions for this account after password change.
    await auth.db.collection<SessionDoc>("sessions").deleteMany({
      userId: user._id,
      _id: { $ne: auth.session.sessionId },
    });

    await recordAudit(auth.db, {
      actorId: user._id,
      actorRole: user.role,
      action: "auth.password_changed",
      entityType: "user",
      entityId: user._id.toHexString(),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
