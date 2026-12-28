import { NextResponse } from "next/server";
import { checkMissingIndexes, getDb } from "@/lib/db.ts";

export const runtime = "nodejs";

export async function GET(): Promise<NextResponse> {
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    const missingIndexes = await checkMissingIndexes(db);
    if (missingIndexes.length > 0) {
      return NextResponse.json(
        {
          ok: false,
          db: "connected",
          missingIndexes,
        },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      {
        ok: true,
        db: "connected",
        missingIndexes: [],
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("Health check failed:", err);
    return NextResponse.json(
      { ok: false, db: "error" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
