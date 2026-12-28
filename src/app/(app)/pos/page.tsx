import { Suspense } from "react";
import { PosTerminal } from "@/components/PosTerminal.tsx";

export default function PosPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-[#64748B]">Loading POS terminal...</div>
      }
    >
      <PosTerminal />
    </Suspense>
  );
}
