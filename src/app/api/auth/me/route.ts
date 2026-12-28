import { NextResponse } from "next/server";
import { ROLE_CAPABILITIES } from "@/lib/auth.ts";
import { handleRouteError, requireApiAuth } from "@/lib/api.ts";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const auth = await requireApiAuth(req, { allowPasswordChange: true });
    if (auth.error) return auth.error;

    return NextResponse.json({
      user: {
        id: auth.session.userId.toHexString(),
        username: auth.session.username,
        name: auth.session.name,
        role: auth.session.role,
        forcePasswordChange: auth.session.forcePasswordChange,
        capabilities: ROLE_CAPABILITIES[auth.session.role],
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
