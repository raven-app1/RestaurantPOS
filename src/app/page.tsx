import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE_NAME, getSessionByToken } from "@/lib/auth.ts";
import { getDb } from "@/lib/db.ts";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token || token.length < 16) {
    redirect("/login");
  }
  const db = await getDb();
  const session = await getSessionByToken(db, token);
  if (session && !session.forcePasswordChange) {
    redirect(session.role === "kitchen" ? "/kds" : "/pos");
  }
  redirect("/login");
}
