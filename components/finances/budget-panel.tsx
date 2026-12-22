"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { fetchBudget, saveBudget } from "@/components/finances/api";
import { Button } from "@/components/ui/button";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/icons";
import {
  budgetBalance, budgetMonthLabel, budgetSections, budgetTransactionsQuery, shiftBudgetMonth,
  type BudgetChange, type BudgetMonth, type BudgetRow, type BudgetSummary,
} from "@/lib/finance/budget-contract";
import { formatReportMoney as money, parseDollarInput } from "@/lib/finance/report-policy";

export function BudgetPanel({ year, month, refreshKey, onMonthChange }: BudgetMonth & {
  refreshKey: number;
  onMonthChange: (period: BudgetMonth) => void;
}) {
  const period = { year, month };
  const [data, setData] = useState<BudgetSummary>();
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState("");
  const [draft, setDraft] = useState("");
  const [preview, setPreview] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const sequence = useRef(0);

  useEffect(() => {
    const request = ++sequence.current;
    void fetchBudget(year, month).then(summary => {
      if (request === sequence.current) {
        setData(summary);
        setSelected([]);
        setError("");
      }
    }).catch(cause => {
      if (request === sequence.current) setError(cause.message || "Could not load budget.");
    });
    return () => { sequence.current++; };
  }, [year, month, refreshKey, retry]);

  async function save(change: BudgetChange) {
    ++sequence.current;
    setBusy(true);
    setError("");
    try {
      const summary = await saveBudget(change);
      ++sequence.current;
      setData(summary);
      setEditing("");
      setSelected([]);
      setPreview(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save target.");
    } finally {
      setBusy(false);
    }
  }

  const prev = shiftBudgetMonth(period, -1);
  const next = shiftBudgetMonth(period, 1);
  const register = (filter?: Parameters<typeof budgetTransactionsQuery>[1]) =>
    `/finances?tab=accounts&${budgetTransactionsQuery(period, filter)}`;
  const sections = data && budgetSections(data);
  const target = parseDollarInput(draft);

  function row(r: BudgetRow) {
    return (
      <li key={r.categoryId} className="space-y-2 py-3 text-sm">
        <div className="flex items-center justify-between gap-3">
          <Link href={register({ categoryId: r.categoryId })} className="min-w-0 hover:underline">
            <span className="block font-medium">{r.name}{r.archived ? " · Archived" : ""}</span>
            <span className="text-xs text-muted-foreground">{r.groupName} · {money(r.actual)} spent</span>
          </Link>
          <div className="shrink-0 text-right tabular-nums">
            {r.archived ? money(r.cashPlan) : (
              <button
                type="button" className="font-medium underline underline-offset-4 disabled:opacity-50"
                aria-label={`Edit ${r.name} target, ${money(r.cashPlan)}`} disabled={busy}
                onClick={() => {
                  setEditing(r.categoryId);
                  setDraft(r.cashPlan || r.reviewed ? String(r.cashPlan) : "");
                  setPreview(false);
                }}
              >
                {r.cashPlan || r.reviewed ? `${money(r.cashPlan)} target` : "Set target"}
              </button>
            )}
            {r.cashPlan || r.actual || r.reviewed ? (
              <p className={r.remaining < 0 ? "text-destructive" : "text-muted-foreground"}>
                {budgetBalance(r.remaining)}
              </p>
            ) : null}
          </div>
        </div>
        {editing === r.categoryId ? (
          <form className="flex flex-wrap items-center justify-end gap-2" onSubmit={event => {
            event.preventDefault();
            if (!busy && target != null) void save({ ...period, action: "set_target", categoryId: r.categoryId, cashPlan: target });
          }}>
            <input autoFocus inputMode="decimal" value={draft} placeholder="0.00"
              aria-label={`${r.name} target in dollars`} disabled={busy}
              onChange={event => setDraft(event.target.value)}
              className="w-28 rounded-md border bg-background px-3 py-1.5 text-right tabular-nums" />
            <Button size="sm" type="submit" disabled={busy || target == null}>Save</Button>
            <Button size="sm" variant="ghost" type="button" disabled={busy} onClick={() => setEditing("")}>Cancel</Button>
            {draft && target == null ? <p role="alert">Enter a non-negative amount in dollars and cents.</p> : null}
          </form>
        ) : null}
      </li>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Budget</h1>
          <p className="text-sm text-muted-foreground">All accounts · posted USD, net of refunds</p>
        </div>
        <nav aria-label="Budget month" className="flex items-center gap-1">
          <Button size="sm" variant="outline" aria-label="Previous month" disabled={busy || prev.year < 2000} onClick={() => onMonthChange(prev)}>
            <ChevronLeftIcon className="size-4" />
          </Button>
          <span className="min-w-[8.5rem] text-center text-sm font-medium">{budgetMonthLabel(period)}</span>
          <Button size="sm" variant="outline" aria-label="Next month" disabled={busy || next.year > 2100} onClick={() => onMonthChange(next)}>
            <ChevronRightIcon className="size-4" />
          </Button>
        </nav>
      </header>
      {error ? <p role="alert" className="text-sm text-destructive">{error}{" "}
        <button className="underline" onClick={() => setRetry(n => n + 1)}>Refresh</button>
      </p> : null}
      {!data || !sections ? (!error && <p role="status">Loading budget…</p>) : (
        <>
          <div className="flex flex-wrap justify-between gap-4 rounded-xl border p-4 text-sm tabular-nums">
            <div>Planned<p className="text-lg font-semibold">{money(data.planned)}</p></div>
            <Link href={register()} className="hover:underline">Spent<p className="text-lg font-semibold">{money(data.actual)}</p></Link>
            <div className={data.remaining < 0 ? "text-destructive" : ""}>
              {data.remaining < 0 ? "Over budget" : "Remaining"}
              <p className="text-lg font-semibold">{money(Math.abs(data.remaining))}</p>
            </div>
          </div>
          <Link href={register({ inboxOnly: "1" })} className="text-sm text-muted-foreground hover:underline">
            Inbox · {money(data.inboxSpent)} excluded
          </Link>
          <div>
            <Button variant="outline" size="sm" disabled={busy} aria-expanded={preview}
              onClick={() => { setPreview(!preview); setEditing(""); setSelected([]); }}>
              {preview ? "Close suggestions" : `Review suggestions (${sections.suggestions.length})`}
            </Button>
            {preview ? (
              <div className="mt-3 flex flex-col gap-3 rounded-xl border p-4 text-sm">
                <p className="text-muted-foreground">
                  {sections.suggestions.length ? "Median net spend over the previous three months. Only selected targets will change."
                    : "No different targets with spending history in all three previous months."}
                </p>
                {sections.suggestions.map(({ category: r, suggestion: s }) => (
                  <label key={r.categoryId} className="flex items-center gap-2">
                    <input type="checkbox" checked={selected.includes(r.categoryId)} disabled={busy}
                      onChange={e => setSelected(e.target.checked ? [...selected, r.categoryId] : selected.filter(id => id !== r.categoryId))} />
                    <span className="flex-1">{r.name}{r.reviewed ? " · Manual" : ""}</span>
                    <span className="tabular-nums">{money(s.previousCashPlan)} → {money(s.cashPlan)}</span>
                  </label>
                ))}
                {sections.suggestions.length ? (
                  <Button size="sm" className="self-start" disabled={busy || !selected.length}
                    onClick={() => void save({ ...period, action: "apply_median_budget", selected: data.suggestions.filter(s => selected.includes(s.categoryId)) })}>
                    Apply selected ({selected.length})
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
          {sections.active.length ? <ul className="divide-y">{sections.active.map(row)}</ul> : null}
          {sections.unused.length ? (
            <details open={!sections.active.length}>
              <summary className="cursor-pointer text-sm font-medium">Other categories ({sections.unused.length})</summary>
              <ul className="divide-y">{sections.unused.map(row)}</ul>
            </details>
          ) : null}
          {!data.rows.length ? <Link className="text-sm underline" href="/settings/money/chart-of-accounts">Add a spending category</Link> : null}
        </>
      )}
    </section>
  );
}
