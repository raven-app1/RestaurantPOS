import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BrandMark } from "@/components/ui.tsx";

export default function NotFoundPage() {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center p-6">
      <div className="sticker-card pop-in w-full max-w-sm p-8 text-center">
        <BrandMark className="mx-auto h-16 w-16" />
        <p className="font-display mt-5 text-6xl font-extrabold leading-none text-primary">404</p>
        <h1 className="mt-3 text-xl font-extrabold text-ink">This table does not exist</h1>
        <p className="mt-2 text-sm font-semibold text-muted">
          The page you asked for is not on the floor plan. Head back to the POS to keep service moving.
        </p>
        <Link
          href="/pos"
          className="mt-6 inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-primary px-4 text-base font-extrabold text-white shadow-[0_14px_28px_-12px_rgb(188_74_31/0.7)] transition hover:brightness-105 active:scale-[0.98]"
        >
          Back to POS
          <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </Link>
      </div>
    </main>
  );
}
