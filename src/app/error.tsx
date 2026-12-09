"use client";

import React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button, Card } from "@/components/ui/primitives";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <Card className="max-w-md p-6 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h2 className="mt-3 text-base font-semibold">Workspace Exception Caught</h2>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          {error.message || "An unexpected error occurred while rendering this module."}
        </p>
        <Button className="mt-4" size="sm" onClick={reset}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry Module
        </Button>
      </Card>
    </div>
  );
}
