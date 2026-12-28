import { Suspense } from "react";
import { PosTerminal } from "@/components/PosTerminal.tsx";

export default function PosPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <span className="sticker-badge flex h-20 w-20 items-center justify-center bg-[#B08D57] text-4xl" aria-hidden="true">
            
          </span>
          <p className="text-base font-black text-[#1C1917]">Firing up the POS…</p>
        </div>
      }
    >
      <PosTerminal />
    </Suspense>
  );
}
