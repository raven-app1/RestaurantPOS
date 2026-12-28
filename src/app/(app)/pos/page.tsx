import { Suspense } from "react";
import { UtensilsCrossed } from "lucide-react";
import { PosTerminal } from "@/components/PosTerminal.tsx";

export default function PosPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <span className="sticker-badge flex h-20 w-20 items-center justify-center bg-gold text-coal" aria-hidden="true">
            <UtensilsCrossed className="h-9 w-9" />
          </span>
          <p className="text-base font-black text-ink">Firing up the POS…</p>
        </div>
      }
    >
      <PosTerminal />
    </Suspense>
  );
}
