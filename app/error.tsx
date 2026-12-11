"use client";

import Link from "next/link";
import { useEffect } from "react";

import { reportAppError } from "@/lib/observability/report-error";

export default function AppError({
  error,
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  useEffect(() => {
    reportAppError(error, {
      source: "app/error.tsx",
      digest: error.digest,
      path: typeof window !== "undefined" ? window.location.pathname : undefined,
    });
  }, [error]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-16 text-foreground">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-border bg-card p-7 shadow-sm">
        <div className="space-y-1.5">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Pearl
          </p>
          <h1 className="text-xl font-semibold tracking-tight">
            Something interrupted this view
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Your workspace data is safe. You can retry this screen or head back
            to Pearl home.
          </p>
          {error.digest ? (
            <p className="pt-1 font-mono text-xs text-muted-foreground/75">
              Ref: {error.digest}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-9 items-center justify-center rounded-lg bg-foreground px-4 text-sm font-medium text-background transition hover:opacity-90"
          >
            Try again
          </button>
          <Link
            href="/"
            className="inline-flex h-9 items-center justify-center rounded-lg border border-border px-4 text-sm font-medium text-foreground transition hover:bg-muted"
          >
            Back to Pearl
          </Link>
        </div>
      </div>
    </main>
  );
}
