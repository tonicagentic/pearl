import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";

import { ErrorState } from "@/components/ui/error-state";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import type { BillSuggestionAction, BillSuggestionPayload } from "@/lib/finance/bill-input";
import { parseDollarInput, sumMoney } from "@/lib/finance/report-policy";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { fetchPlanSummary, resolveBillSuggestion, type PlanSummaryPayload } from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";
import { queryErrorMessage, queryKeys, showQueryErrorBanner } from "@/src/query-client";
import {
  FinanceButton as Button, AmountRow, FinanceCard, FinanceDivider, FinanceEmpty, FinanceRow, FinanceSection, FinanceSheet,
  SegmentedControl, financeDate, humanize, money, tabular,
} from "./finance-ui";
import { BillFields, cadenceLabel } from "./spend-bills-section";

const KINDS: Record<string, string> = {
  bill: "Bill", tax: "Taxes", trip: "Trip", rx: "Prescription", vision: "Vision supplies",
  appointment: "Appointment", document: "Document renewal",
};

export function usePlanSummary(year: number, month: number) {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { ready, pending } = useFinanceState();
  const [busy, setBusy] = useState(false);
  const unavailable = offline && !ready;
  const query = useQuery({
    queryKey: queryKeys.financesPlanSummary(year, month),
    queryFn: () => fetchPlanSummary(year, month),
    enabled: !offline,
  });
  const save = async (write: () => Promise<unknown>) => {
    if (unavailable || busy) return false;
    setBusy(true);
    try {
      await write();
      await invalidateFinanceQueries(queryClient);
      return true;
    } catch (cause) {
      Alert.alert("Couldn’t save", queryErrorMessage(cause, "Check your connection and try again."));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { query, save, busy, offline, unavailable, syncing: offline || (ready && pending) };
}

export function PlanStatus({ query, offline, label }: {
  query: ReturnType<typeof usePlanSummary>["query"]; offline: boolean; label: string;
}) {
  if (query.isLoading && !query.data) return <ActivityIndicator />;
  if (offline && !query.data) return <ErrorState variant="offline" compact />;
  if (query.error && (!query.data || showQueryErrorBanner(offline, query.error))) {
    return <RetryBanner message={queryErrorMessage(query.error, `Couldn’t load ${label}.`)}
      onPress={() => void query.refetch()} />;
  }
  return null;
}

/** Older cached payloads still mix estimates into the upcoming list. */
function confirmed(data: PlanSummaryPayload) {
  if (data.confirmedUpcoming) return data.confirmedUpcoming;
  const strip = (w: PlanSummaryPayload["upcomingNext30Days"]) => ({
    ...w,
    count: w.count - (w.estimatedCount ?? 0),
    total: sumMoney([w.total ?? 0, -(w.estimatedTotal ?? 0)]),
  });
  return {
    upcoming: data.upcoming.filter((item) => !item.estimated),
    upcomingNext30Days: strip(data.upcomingNext30Days),
    upcomingNext90Days: strip(data.upcomingNext90Days),
  };
}

function unpriced(w: PlanSummaryPayload["upcomingNext30Days"]) {
  return w.unpricedCount ?? Number(w.totalLabel.match(/\+ (\d+) unpriced$/)?.[1] ?? 0);
}

function SuggestionSheet({ suggestion: s, categories, disabled, save, onClose }: {
  suggestion: BillSuggestionPayload;
  categories: { id: string; label: string }[];
  disabled: boolean;
  save: (write: () => Promise<unknown>) => Promise<boolean>;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState(String(s.amount));
  const [nextDate, setNextDate] = useState(s.nextDate?.slice(0, 10) ?? "");
  const [cadence, setCadence] = useState(s.cadence);
  const [categoryId, setCategoryId] = useState(s.categoryId ?? "");
  const dollars = parseDollarInput(amount);
  const act = async (action: BillSuggestionAction) => {
    if (await save(() => resolveBillSuggestion(s.id, { ...action, revision: s.revision }))) onClose();
  };
  return (
    <FinanceSheet open onClose={onClose} title={editing ? "Edit suggestion" : s.name}>
      {editing ? <>
        <BillFields amount={amount} setAmount={setAmount} nextDate={nextDate} setNextDate={setNextDate}
          cadence={cadence} setCadence={setCadence} categoryId={categoryId} setCategoryId={setCategoryId}
          options={categories} recurring />
        <Button label="Save changes" disabled={disabled || !dollars || !nextDate}
          onPress={() => dollars && void act({ action: "edit",
            changes: { amount: dollars, nextDate, cadence, categoryId: categoryId || null } })} />
        <Button label="Cancel" variant="ghost" onPress={() => setEditing(false)} />
      </> : <>
        <FinanceCard>
          <AmountRow label="Amount" value={money(s.amount)} strong />
          <AmountRow label="Frequency" value={cadenceLabel(s.cadence)} />
          <AmountRow label="Next expected" value={financeDate(s.nextDate, { year: true })} />
          <AmountRow label="Category" value={s.categoryName ?? "Uncategorized"} />
        </FinanceCard>
        {s.samples?.length ? (
          <FinanceSection title="Recent charges" detail={`${s.hitCount} charges found`}>
            <FinanceCard>
              {s.samples.map((t) => <AmountRow key={t.id} label={t.dateLabel} value={t.amountLabel} />)}
            </FinanceCard>
          </FinanceSection>
        ) : null}
        <View className="gap-2">
          <Button label="Add as bill" disabled={disabled} onPress={() => void act({ action: "accept" })} />
          <View className="flex-row flex-wrap justify-center gap-2">
            <Button size="sm" label="Edit" variant="secondary" disabled={disabled} onPress={() => setEditing(true)} />
            <Button size="sm" label="Skip once" variant="secondary" disabled={disabled} onPress={() => void act({ action: "skip" })} />
            <Button size="sm" label="Dismiss" variant="ghost" disabled={disabled} onPress={() => void act({ action: "dismiss" })} />
          </View>
        </View>
      </>}
    </FinanceSheet>
  );
}

/** Upcoming confirmed payments and suggested bills. */
export function FinancesPlanPanel({ year, month, categories }: {
  year: number; month: number; categories?: { id: string; label: string }[];
}) {
  const { query, save, busy, offline, syncing } = usePlanSummary(year, month);
  const [horizon, setHorizon] = useState<30 | 90>(30);
  const [selected, setSelected] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const data = query.data;
  const status = <PlanStatus query={query} offline={offline} label="upcoming payments" />;
  if (!data) return status;

  const upcoming = confirmed(data);
  const due = horizon === 30 ? upcoming.upcomingNext30Days : upcoming.upcomingNext90Days;
  const items = upcoming.upcoming.filter((item) => item.date).slice(0, due.count);
  const missing = unpriced(due);
  const billCategories = categories ?? (data.lifestyle?.rows ?? []).filter((r) => r.groupKind === "lifestyle")
    .map((r) => ({ id: r.categoryId, label: `${r.groupName} · ${r.categoryName}` }));
  const suggestions = [...data.billSuggestions].sort((a, b) => Number(b.estimated) - Number(a.estimated));
  const shown = showAll ? suggestions : suggestions.slice(0, 4);
  const active = suggestions.find((s) => s.id === selected);

  return (
    <View className="gap-6">
      {status}
      <FinanceSection title="Coming up">
        <FinanceCard flush>
          <View className="flex-row items-center justify-between gap-3 p-4">
            <View className="min-w-0 flex-1 gap-0.5">
              <Text variant="title" style={tabular}>
                {due.count && missing === due.count ? `${due.count} ${due.count === 1 ? "item" : "items"}` : money(due.total)}
              </Text>
              <Text variant="caption">
                {due.count && missing === due.count ? `${missing} without an amount` : <>
                  {due.count} {due.count === 1 ? "item" : "items"}
                  {missing ? ` · ${missing} without an amount` : ""}
                </>}
                {due.count > items.length ? ` · showing ${items.length}` : ""}
              </Text>
            </View>
            <SegmentedControl compact value={horizon} onChange={setHorizon}
              options={[{ value: 30, label: "30 days" }, { value: 90, label: "90 days" }]} />
          </View>
          {items.length ? items.map((item) => (
            <FinanceRow key={item.id} divider title={item.title}
              subtitle={`${KINDS[item.kind] ?? humanize(item.kind)} · ${financeDate(item.date)}`}
              value={item.amountLabel ?? "No amount"} valueTone={item.amountLabel ? "default" : "muted"} />
          )) : (
            <>
              <FinanceDivider />
              <FinanceEmpty title="Nothing due" detail={`No confirmed payments in the next ${horizon} days.`} />
            </>
          )}
        </FinanceCard>
      </FinanceSection>

      {suggestions.length ? (
        <FinanceSection title="Suggested bills"
          detail={syncing ? "Review suggestions once your transactions have synced." : "Recurring charges Pearl found in your transactions"}
          action={suggestions.length > 4 ? { label: showAll ? "Show less" : `Show all ${suggestions.length}`,
            onPress: () => setShowAll(!showAll) } : undefined}>
          <FinanceCard flush>
            {shown.map((s, i) => (
              <FinanceRow key={s.id} divider={i > 0} title={s.name}
                subtitle={`${cadenceLabel(s.cadence)} · ${s.hitCount} charges`}
                value={money(s.amount)} valueDetail={s.estimated ? `Next ${financeDate(s.nextDate)}` : "Possible"}
                disabled={busy || syncing || !s.revision} onPress={() => setSelected(s.id)} />
            ))}
          </FinanceCard>
        </FinanceSection>
      ) : null}

      {active ? (
        <SuggestionSheet key={active.revision ?? active.id} suggestion={active} categories={billCategories}
          disabled={busy || syncing} save={save} onClose={() => setSelected(null)} />
      ) : null}
    </View>
  );
}
