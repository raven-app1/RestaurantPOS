import Link from "next/link";

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6">
      <div className="w-full max-w-sm rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-6 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#FEE2E2] text-sm font-bold text-[#991B1B]">
          OFF
        </div>
        <h1 className="text-lg font-semibold text-[#0F172A]">You are offline</h1>
        <p className="mt-2 text-sm text-[#64748B]">
          Drafts and queued orders remain safe in local storage. Reconnect to load live data and process payments.
        </p>
        <Link
          href="/pos"
          className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-[#FFFFFF]"
        >
          Retry POS
        </Link>
      </div>
    </main>
  );
}
