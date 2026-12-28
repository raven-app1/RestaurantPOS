import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { recordAudit } from "@/lib/audit.ts";
import { generateTemporaryPassword, hashPassword } from "@/lib/auth.ts";
import {
  handleRouteError,
  jsonError,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/api.ts";
import { toObjectId, type SessionDoc, type UserDoc } from "@/lib/db.ts";
import { createUserSchema, userActionSchema } from "@/lib/schemas.ts";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "users:manage" });
    if (auth.error) return auth.error;

    const users = await auth.db
      .collection<UserDoc>("users")
      .find({}, { projection: { passwordHash: 0 } })
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();

    return NextResponse.json({
      users: users.map((u) => ({
        id: u._id.toHexString(),
        username: u.username,
        name: u.name,
        role: u.role,
        active: u.active,
        forcePasswordChange: Boolean(u.forcePasswordChange),
        createdAt: u.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "users:manage" });
    if (auth.error) return auth.error;

    const parsed = await parseJsonBody(req, createUserSchema);
    if (parsed.error) return parsed.error;

    const tempPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(tempPassword);
    const now = new Date();
    const userId = new ObjectId();

    await auth.db.collection<UserDoc>("users").insertOne({
      _id: userId,
      username: parsed.data.username.toLowerCase(),
      name: parsed.data.name,
      role: parsed.data.role,
      passwordHash,
      active: true,
      forcePasswordChange: true,
      createdAt: now,
    });

    await recordAudit(auth.db, {
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "user.created",
      entityType: "user",
      entityId: userId.toHexString(),
      after: {
        username: parsed.data.username.toLowerCase(),
        name: parsed.data.name,
        role: parsed.data.role,
        forcePasswordChange: true,
      },
    });

    // ponytail: admin-issued single-use temporary passwords until SMTP provider is configured.
    return NextResponse.json(
      {
        user: {
          id: userId.toHexString(),
          username: parsed.data.username.toLowerCase(),
          name: parsed.data.name,
          role: parsed.data.role,
          active: true,
          forcePasswordChange: true,
          createdAt: now.toISOString(),
        },
        temporaryPassword: tempPassword,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "users:manage" });
    if (auth.error) return auth.error;

    const parsed = await parseJsonBody(req, userActionSchema);
    if (parsed.error) return parsed.error;

    const userId = toObjectId(parsed.data.userId);
    if (!userId) return jsonError(400, "Invalid userId");

    const usersCol = auth.db.collection<UserDoc>("users");
    const target = await usersCol.findOne(
      { _id: userId },
      { projection: { passwordHash: 0 } }
    );
    if (!target) return jsonError(404, "User not found");

    if (parsed.data.action === "deactivate") {
      if (userId.equals(auth.session.userId)) {
        return jsonError(400, "You cannot deactivate your own account");
      }
      await usersCol.updateOne({ _id: userId }, { $set: { active: false } });
      await auth.db.collection<SessionDoc>("sessions").deleteMany({ userId });
      await recordAudit(auth.db, {
        actorId: auth.session.userId,
        actorRole: auth.session.role,
        action: "user.deactivated",
        entityType: "user",
        entityId: userId.toHexString(),
        before: { active: target.active },
        after: { active: false },
      });
      return NextResponse.json({ ok: true });
    }

    if (parsed.data.action === "activate") {
      await usersCol.updateOne({ _id: userId }, { $set: { active: true } });
      await recordAudit(auth.db, {
        actorId: auth.session.userId,
        actorRole: auth.session.role,
        action: "user.activated",
        entityType: "user",
        entityId: userId.toHexString(),
        before: { active: target.active },
        after: { active: true },
      });
      return NextResponse.json({ ok: true });
    }

    const tempPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(tempPassword);
    await usersCol.updateOne(
      { _id: userId },
      { $set: { passwordHash, forcePasswordChange: true } }
    );
    await auth.db.collection<SessionDoc>("sessions").deleteMany({ userId });

    await recordAudit(auth.db, {
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "user.password_reset_issued",
      entityType: "user",
      entityId: userId.toHexString(),
      after: { forcePasswordChange: true },
    });

    return NextResponse.json({ ok: true, temporaryPassword: tempPassword });
  } catch (err) {
    return handleRouteError(err);
  }
}
