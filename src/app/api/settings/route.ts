import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit.ts";
import { handleRouteError, parseJsonBody, requireApiAuth } from "@/lib/api.ts";
import type { SettingsDoc } from "@/lib/db.ts";
import { updateSettingsSchema } from "@/lib/schemas.ts";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req);
    if (auth.error) return auth.error;

    const settings = await auth.db
      .collection<SettingsDoc>("settings")
      .findOne({ _id: "default" });

    return NextResponse.json({
      settings: settings
        ? {
            name: settings.name,
            currency: settings.currency,
            taxBps: settings.taxBps,
            taxInclusive: settings.taxInclusive,
            taxRounding: settings.taxRounding,
            discountBeforeTax: settings.discountBeforeTax,
            serviceChargeBps: settings.serviceChargeBps,
            timezone: settings.timezone,
            allowNegativeStock: settings.allowNegativeStock,
            receiptFooter: settings.receiptFooter,
            updatedAt: settings.updatedAt.toISOString(),
          }
        : null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { capability: "settings:write" });
    if (auth.error) return auth.error;

    const parsed = await parseJsonBody(req, updateSettingsSchema);
    if (parsed.error) return parsed.error;

    const col = auth.db.collection<SettingsDoc>("settings");
    const before = await col.findOne({ _id: "default" });
    const now = new Date();
    const after = await col.findOneAndUpdate(
      { _id: "default" },
      {
        $set: {
          ...parsed.data,
          taxRounding: "half_up",
          updatedAt: now,
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    await recordAudit(auth.db, {
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "settings.updated",
      entityType: "settings",
      entityId: "default",
      before,
      after,
    });

    return NextResponse.json({ settings: after });
  } catch (err) {
    return handleRouteError(err);
  }
}
