import Link from "next/link";
import { ArrowLeft, Landmark } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-400">
        <Landmark className="h-6 w-6" />
      </div>
      <h1 className="mt-4 text-2xl font-bold tracking-tight">404 · Route Not Found</h1>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">
        The requested ledger route does not exist in this control plane.
      </p>
      <Link
        href="/"
        className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Return to Command Center
      </Link>
    </div>
  );
}
