"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2Icon } from "@/components/ui/icons";
import { billCadences, type BillSuggestionAction, type BillSuggestionPayload } from "@/lib/finance/bill-input";
import { formatReportMoney, parseDollarInput, sumMoney } from "@/lib/finance/report-policy";

import {
  createMoneyGoal,
  fetchPlanSummary,
  patchMoneyGoal,
  resolveBillSuggestion,
  upsertFuturePlan,
  type PlanSummaryPayload,
} from "@/components/finances/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STRATEGY_OPTIONS = [
  "conservative",
  "balanced",
  "income",
  "growth",
  "custom",
] as const;

function BillPrediction({ suggestion: s, categories, disabled, save }: {
  suggestion: BillSuggestionPayload;
  categories: PlanSummaryPayload["lifestyle"]["rows"];
  disabled: boolean;
  save: (id: string, action: BillSuggestionAction) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState(String(s.amount));
  const [nextDate, setNextDate] = useState(s.nextDate.slice(0, 10));
  const [cadence, setCadence] = useState(s.cadence);
  const [categoryId, setCategoryId] = useState(s.categoryId ?? "");
  const options = categories.filter((c) => c.groupKind === "lifestyle");
  const dollars = parseDollarInput(amount);
  const inputClass = "block h-9 w-full rounded-md border bg-background px-2 text-sm text-foreground";
  const submit = async () => {
    if (!dollars || !nextDate) return;
    const ok = await save(s.id, {
      action: "edit", revision: s.revision, changes: { amount: dollars, nextDate, cadence, categoryId: categoryId || null },
    });
    if (ok) setEditing(false);
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <div className="min-w-0">
        <p className="font-medium">{s.name} · {s.amountLabel} {s.cadence.replace("_", "-")}</p>
        <p className="text-muted-foreground">
          {s.estimated ? "Estimate" : "Suggestion only · not forecast"} · next {s.nextDateLabel}
          {s.categoryName ? ` · ${s.categoryName}` : ""}
        </p>
        <details className="mt-1 text-xs text-muted-foreground">
          <summary className="cursor-pointer hover:text-foreground">{s.hitCount} charges · last {s.lastSeenLabel}</summary>
          {s.samples.map((t) => <p className="mt-1 tabular-nums" key={t.id}>{t.dateLabel} · {t.amountLabel}</p>)}
        </details>
      </div>
      {editing ? (
        <div className="flex w-full flex-wrap items-end gap-2 text-xs text-muted-foreground">
          <label className="w-24">Amount
            <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label>Next due
            <input className={inputClass} type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
          </label>
          <label>Frequency
            <select className={inputClass} value={cadence} onChange={(e) => setCadence(e.target.value)}>
              {billCadences.filter((c) => c.value !== "one_time").map((c) =>
                <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
          <label className="min-w-36 flex-1">Category
            <select className={inputClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              {!options.some((c) => c.categoryId === s.categoryId) ?
                <option value={s.categoryId ?? ""}>{s.categoryName ?? "Automatic"}</option> : null}
              {options.map((c) => <option key={c.categoryId} value={c.categoryId}>{c.groupName} · {c.categoryName}</option>)}
            </select>
          </label>
          <Button size="sm" disabled={disabled || !dollars || !nextDate} onClick={() => void submit()}>Save estimate</Button>
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => setEditing(false)}>Cancel</Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1">
          <Button size="sm" disabled={disabled} onClick={() => void save(s.id, { action: "accept", revision: s.revision })}>Confirm</Button>
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => {
            setAmount(String(s.amount)); setNextDate(s.nextDate.slice(0, 10)); setCadence(s.cadence);
            setCategoryId(s.categoryId ?? ""); setEditing(true);
          }}>Edit</Button>
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void save(s.id, { action: "skip", revision: s.revision })}>Skip once</Button>
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void save(s.id, { action: "dismiss", revision: s.revision })}>Dismiss</Button>
        </div>
      )}
    </li>
  );
}

/** Forward-looking cash plan: dues, goals, nest egg. */
export function PlanPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const now = new Date();
  const params = useSearchParams();
  const y = Number(params.get("year"));
  const m = Number(params.get("month"));
  const year = Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : now.getFullYear();
  const month = Number.isInteger(m) && m >= 1 && m <= 12 ? m : now.getMonth() + 1;
  const [horizon, setHorizon] = useState<"30" | "90">("30");
  const [data, setData] = useState<PlanSummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [goalName, setGoalName] = useState("");
  const [goalKind, setGoalKind] = useState<"save" | "spend">("save");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalSetAside, setGoalSetAside] = useState("");

  const [contribution, setContribution] = useState("");
  const [strategyKey, setStrategyKey] = useState("balanced");

  const loadSeq = useRef(0);

  const load = useCallback(async (y: number, m: number, seq: number) => {
    setLoading(true);
    setError(null);
    try {
      const payload = await fetchPlanSummary(y, m);
      if (seq !== loadSeq.current) return;
      setData(payload);
      setContribution(String(payload.future.plan.monthlyContribution));
      setStrategyKey(payload.future.plan.strategyKey);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setError(err instanceof Error ? err.message : "Failed to load plan");
      setData(null);
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const seq = ++loadSeq.current;
    void load(year, month, seq);
  }, [year, month, load, refreshKey]);

  const savePrediction = async (id: string, action: BillSuggestionAction) => {
    setBusy(true);
    try {
      await resolveBillSuggestion(id, action);
      await load(year, month, ++loadSeq.current);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this prediction.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const onAddGoal = async () => {
    const name = goalName.trim();
    const target = parseDollarInput(goalTarget);
    const monthlySetAside = parseDollarInput(goalSetAside.trim() || "0");
    if (!name || !target || monthlySetAside == null) {
      setError("Enter a name, positive target and valid monthly amount.");
      return;
    }
    setBusy(true);
    try {
      await createMoneyGoal({
        name,
        kind: goalKind,
        targetAmount: target,
        monthlySetAside,
      });
      setGoalName("");
      setGoalTarget("");
      setGoalSetAside("");
      await load(year, month, ++loadSeq.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add goal");
    } finally {
      setBusy(false);
    }
  };

  const onUpdateGoal = async (id: string, fundedAmount?: number) => {
    setBusy(true);
    try {
      await patchMoneyGoal(id, fundedAmount == null ? { isActive: false } : { fundedAmount });
      await load(year, month, ++loadSeq.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update goal");
    } finally {
      setBusy(false);
    }
  };

  const onSaveFuture = async () => {
    const monthlyContribution = parseDollarInput(contribution);
    if (monthlyContribution == null) {
      setError("Enter a non-negative monthly contribution.");
      return;
    }
    setBusy(true);
    try {
      await upsertFuturePlan({
        monthlyContribution,
        strategyKey,
      });
      await load(year, month, ++loadSeq.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save plan");
    } finally {
      setBusy(false);
    }
  };

  if ((loading && !data) || (data && (data.year !== year || data.month !== month))) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2Icon className="size-4 animate-spin" />
        Loading plan…
      </div>
    );
  }

  if (error && !data) {
    return <div role="alert" className="py-4 text-sm text-destructive">
      {error} <button type="button" onClick={() => void load(year, month, ++loadSeq.current)}>Retry</button>
    </div>;
  }

  if (!data) return null;

  const dueTotal =
    horizon === "30"
      ? data.upcomingNext30Days
      : data.upcomingNext90Days;
  const upcomingItems = data.upcoming.filter((item) => item.date).slice(0, dueTotal.count);

  return (
    <div className="flex flex-col gap-6">
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : null}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-medium text-muted-foreground">
              Coming up
            </h2>
            <p className="text-2xl font-semibold tabular-nums tracking-tight">
              {dueTotal.totalLabel}
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                next {horizon} days · {dueTotal.count} {dueTotal.count === 1 ? "item" : "items"}
                {dueTotal.count > upcomingItems.length ? ` · showing first ${upcomingItems.length}` : ""}
              </span>
            </p>
            {dueTotal.estimatedCount > 0 ? (
              <p className="text-sm text-muted-foreground">Includes {dueTotal.estimatedTotalLabel} in estimated bills</p>
            ) : null}
          </div>
          <div className="flex gap-1 rounded-md border p-0.5">
            {(["30", "90"] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizon(h)}
                className={cn(
                  "rounded px-2.5 py-1 text-xs",
                  horizon === h
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {h}d
              </button>
            ))}
          </div>
        </div>

        {upcomingItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing due in this window.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {upcomingItems.map((item) => (
              <li
                key={item.id}
                className="flex items-baseline justify-between gap-3 text-sm"
              >
                <span className="min-w-0">
                  {item.kind === "tax" ? (
                    <Link href={item.href} className="font-medium underline">{item.title}</Link>
                  ) : <span className="font-medium">{item.title}</span>}
                  <span className="text-muted-foreground">
                    {" "}
                    · {item.estimated ? "Estimated bill" : item.kind}
                    {item.dateLabel ? ` · ${item.dateLabel}` : ""}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">
                  {item.amountLabel ?? "—"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.billSuggestions.length > 0 ? (
        <section className="flex flex-col gap-3 border-t pt-4">
          <h2 className="text-sm font-medium text-muted-foreground">
            Recurring charges
          </h2>
          <ul className="flex flex-col gap-3">
            {data.billSuggestions.map((s) => (
              <BillPrediction key={s.revision} suggestion={s} categories={data.lifestyle.rows}
                disabled={busy || loading} save={savePrediction} />
            ))}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col gap-3 border-t pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-medium">{data.monthLabel}</h2>
          <Link className="text-sm underline" href={`/finances?tab=budget&year=${year}&month=${month}`}>
            Open budget
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">
          Posted USD across all accounts · planned {data.envelopeTotals.plannedLabel}
          {" · "}spent {data.envelopeTotals.actualLabel}
          {" · "}goals set aside {data.envelopeTotals.goalsSetAsideLabel}
        </p>
      </section>

      <section className="flex flex-col gap-3 border-t pt-4">
        <h2 className="text-sm font-medium text-muted-foreground">
          Save for / want
        </h2>
        {data.goals.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Track a trip fund, gadget, or emergency buffer.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {data.goals.map((g) => (
              <li key={g.id} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">
                    {g.name}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {g.kind}
                      {g.monthlySetAside > 0
                        ? ` · ${g.monthlySetAsideLabel}/mo`
                        : ""}
                    </span>
                  </span>
                  <span className="tabular-nums">
                    {formatReportMoney(g.fundedAmount)} / {formatReportMoney(g.targetAmount)}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-foreground/70"
                    style={{ width: `${g.progressPercent}%` }}
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || g.fundedAmount >= g.targetAmount}
                    onClick={() => void onUpdateGoal(g.id, Math.min(g.targetAmount, sumMoney([g.fundedAmount, 100])))}
                  >
                    {g.fundedAmount >= g.targetAmount ? "Funded" : `+${formatReportMoney(Math.min(100, g.targetAmount - g.fundedAmount))}`}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void onUpdateGoal(g.id)}
                  >
                    Archive
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <input
            className="h-9 min-w-[10rem] flex-1 rounded-md border bg-background px-3 text-sm"
            placeholder="Goal name"
            value={goalName}
            onChange={(e) => setGoalName(e.target.value)}
          />
          <select
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={goalKind}
            onChange={(e) =>
              setGoalKind(e.target.value === "spend" ? "spend" : "save")
            }
          >
            <option value="save">Save</option>
            <option value="spend">Want</option>
          </select>
          <input
            className="h-9 w-28 rounded-md border bg-background px-3 text-sm"
            placeholder="Target $"
            inputMode="decimal"
            value={goalTarget}
            onChange={(e) => setGoalTarget(e.target.value)}
          />
          <input
            className="h-9 w-28 rounded-md border bg-background px-3 text-sm"
            placeholder="$/mo"
            inputMode="decimal"
            value={goalSetAside}
            onChange={(e) => setGoalSetAside(e.target.value)}
          />
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void onAddGoal()}
          >
            Add
          </Button>
        </div>
      </section>

      <section className="flex flex-col gap-3 border-t pt-4">
        <h2 className="text-sm font-medium text-muted-foreground">
          Longer term
        </h2>
        <div className="grid gap-2 sm:grid-cols-3">
          <div>
            <p className="text-xs text-muted-foreground">Nest egg needed</p>
            <p className="text-lg font-semibold tabular-nums">
              {data.future.portfolio.requiredNestEggLabel}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Funded</p>
            <p className="text-lg font-semibold tabular-nums">
              {data.future.portfolio.fundedPercentLabel}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Gap</p>
            <p className="text-lg font-semibold tabular-nums">
              {data.future.portfolio.gapLabel}
            </p>
          </div>
        </div>
        {data.future.projection.crossoverYearRealLabel ? (
          <p className="text-sm text-muted-foreground">
            On track for lifestyle cover around{" "}
            {data.future.projection.crossoverYearRealLabel} (inflation-adjusted).
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Ending real balance{" "}
            {data.future.projection.endingRealLabel} over{" "}
            {data.future.plan.horizonYears} years.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <input
            className="h-9 w-36 rounded-md border bg-background px-3 text-sm"
            placeholder="Monthly contribute"
            inputMode="decimal"
            value={contribution}
            onChange={(e) => setContribution(e.target.value)}
          />
          <select
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={strategyKey}
            onChange={(e) => setStrategyKey(e.target.value)}
          >
            {STRATEGY_OPTIONS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void onSaveFuture()}
          >
            Save projection
          </Button>
        </div>
      </section>

      {data.recentBillLinks.length > 0 ? (
        <section className="flex flex-col gap-2 border-t pt-4">
          <h2 className="text-sm font-medium text-muted-foreground">
            Recently linked bills
          </h2>
          <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
            {data.recentBillLinks.map((r) => (
              <li key={r.transactionId} className="flex justify-between gap-3">
                <span className="truncate">
                  {r.billName}
                  {r.memo ? ` · ${r.memo}` : ""}
                </span>
                <span className="shrink-0 tabular-nums">
                  {r.amountLabel} · {r.dateLabel}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
