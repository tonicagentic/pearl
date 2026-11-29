"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { createBill } from "@/components/finances/api";
import type { MonthSpendSummary } from "@/lib/finance/spend-summary";

const CADENCES = [
  { value: "monthly", label: "Monthly" },
  { value: "weekly", label: "Weekly" },
  { value: "semi_annual", label: "Semi-annual" },
  { value: "annual", label: "Annual" },
  { value: "one_time", label: "One-time" },
] as const;

/** Bills planned vs paid this month under Spend. */
export function SpendBillsSection({
  summary,
  onChanged,
}: {
  readonly summary: MonthSpendSummary;
  readonly onChanged: () => void;
}) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [cadence, setCadence] = useState("monthly");
  const [categoryId, setCategoryId] = useState(
    summary.billCategoryOptions[0]?.id ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onAdd = async () => {
    const trimmed = name.trim();
    const amt = Number(amount);
    if (!trimmed || !categoryId || !Number.isFinite(amt)) return;
    setBusy(true);
    setError(null);
    try {
      await createBill({
        name: trimmed,
        categoryId,
        amount: amt,
        cadence,
      });
      setName("");
      setAmount("");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add bill.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-lg border bg-card px-3 py-4 sm:px-4">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Bills</h2>
        <p className="text-sm tabular-nums text-muted-foreground">
          {summary.billsMonthPaidLabel} paid · {summary.billsMonthlyBurnLabel}
          /mo planned
        </p>
      </div>

      {summary.bills.length === 0 ? (
        <p className="mb-3 text-sm text-muted-foreground">
          No active bills yet. Add rent, subscriptions, and other recurring
          payments.
        </p>
      ) : (
        <ul className="mb-4 flex flex-col gap-2">
          {summary.bills.map((b) => (
            <li
              key={b.id}
              className="flex items-baseline justify-between gap-3 text-sm"
            >
              <span className="min-w-0">
                <span className="font-medium">{b.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {b.groupName} · {b.categoryName}
                  {b.nextDateLabel ? ` · due ${b.nextDateLabel}` : ""}
                </span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <span className="block font-medium">{b.monthPaidLabel}</span>
                <span className="block text-xs text-muted-foreground">
                  of {b.monthlyExpectedLabel}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {error ? <p className="mb-2 text-sm text-destructive">{error}</p> : null}

      <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:flex-wrap sm:items-end">
        <label className="flex min-w-[10rem] flex-1 flex-col gap-1 text-sm">
          <span className="text-xs text-muted-foreground">Name</span>
          <input
            className="h-8 rounded-md border bg-background px-2 text-sm"
            placeholder="Bill name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="flex w-24 flex-col gap-1 text-sm">
          <span className="text-xs text-muted-foreground">Amount</span>
          <input
            className="h-8 rounded-md border bg-background px-2 text-sm tabular-nums"
            inputMode="decimal"
            placeholder="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label className="flex min-w-[8rem] flex-col gap-1 text-sm">
          <span className="text-xs text-muted-foreground">Cadence</span>
          <select
            className="h-8 rounded-md border bg-background px-2 text-sm"
            value={cadence}
            onChange={(e) => setCadence(e.target.value)}
          >
            {CADENCES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-sm">
          <span className="text-xs text-muted-foreground">Category</span>
          <select
            className="h-8 rounded-md border bg-background px-2 text-sm"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            {summary.billCategoryOptions.length === 0 ? (
              <option value="">No categories</option>
            ) : (
              summary.billCategoryOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))
            )}
          </select>
        </label>
        <Button
          type="button"
          size="sm"
          disabled={
            busy || !name.trim() || !categoryId || !Number.isFinite(Number(amount))
          }
          onClick={() => void onAdd()}
        >
          {busy ? "Adding…" : "Add bill"}
        </Button>
      </div>
    </section>
  );
}
