"use client";

import { Loader2Icon } from "@/components/ui/icons";
import type { ReactNode } from "react";

/** Scroll frame for Finances — tabs live in FinancesHub (in-view, not routes). */
export function FinancesShell({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
          {children}
        </div>
      </div>
    </div>
  );
}

export function FinancesLoading({
  label = "Loading…",
}: {
  readonly label?: string;
}) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
      {label}
    </div>
  );
}

export function FinancesCard({
  title = "Finances",
  message,
}: {
  readonly title?: string;
  readonly message: string;
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="text-base font-medium">{title}</div>
      <p className="mt-1 text-sm text-muted-foreground">{message}</p>
    </div>
  );
}
