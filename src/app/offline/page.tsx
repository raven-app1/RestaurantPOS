import Link from "next/link";
import { WifiOff } from "lucide-react";

export default function OfflinePage() {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center p-6">
      <div className="sticker-card pop-in w-full max-w-sm p-6 text-center">
        <span className="sticker-badge mx-auto flex h-20 w-20 items-center justify-center bg-[#FEE2E2] text-4xl" aria-hidden="true">
          
        </span>
        <h1 className="mt-3 flex items-center justify-center gap-2 text-lg font-black text-[#1C1917]">
          <WifiOff className="h-5 w-5 text-[#EF4444]" aria-hidden="true" />
          Wi-Fi took a nap
        </h1>
        <p className="mt-2 text-sm font-medium text-[#78716C]">
          Your drafts &amp; queued orders are safe on this device . Reconnect to sync &amp; take payments.
        </p>
        <Link
          href="/pos"
          className="sticker-btn mt-5 inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#B08D57] px-4 text-base font-black text-[#1C1917]"
        >
           Retry POS 
        </Link>
      </div>
    </main>
  );
}
