import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ROLE_CAPABILITIES,
  SESSION_COOKIE_NAME,
  getSessionByToken,
} from "@/lib/auth.ts";
import { getDb, type SettingsDoc } from "@/lib/db.ts";
import { Shell } from "@/components/Shell.tsx";

export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token || token.length < 16) {
    redirect("/login");
  }
  const db = await getDb();
  const session = await getSessionByToken(db, token);

  if (!session || session.forcePasswordChange) {
    redirect("/login");
  }

  const settings = await db
    .collection<SettingsDoc>("settings")
    .findOne({ _id: "default" });

  return (
    <Shell
      user={{
        id: session.userId.toHexString(),
        username: session.username,
        name: session.name,
        role: session.role,
        capabilities: [...ROLE_CAPABILITIES[session.role]],
      }}
      settings={{
        name: settings?.name ?? "My Restaurant",
        currency: settings?.currency ?? "USD",
        taxBps: settings?.taxBps ?? 1000,
        taxInclusive: settings?.taxInclusive ?? false,
        discountBeforeTax: settings?.discountBeforeTax ?? true,
        serviceChargeBps: settings?.serviceChargeBps ?? 0,
        timezone: settings?.timezone ?? "UTC",
        allowNegativeStock: settings?.allowNegativeStock ?? false,
        receiptFooter: settings?.receiptFooter ?? "Thank you for dining with us!",
      }}
    >
      {children}
    </Shell>
  );
}
