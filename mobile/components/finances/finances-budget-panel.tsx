import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFinancePush } from "@/components/finances/finance-navigation";
import { BudgetCashFlow } from "@/components/finances/finances-budget-cash-flow";
import { FinancesGoalsSection } from "@/components/finances/finances-goals-section";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { CheckIcon } from "@/components/ui/icons";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  budgetBalance, budgetMonthLabel, budgetSections, budgetTargets, budgetTransactionsQuery, groupBudgetRows,
  hasBudgetTarget, shiftBudgetMonth, type BudgetChange, type BudgetMonth, type BudgetRow,
} from "@/lib/finance/budget-contract";
import { parseDollarInput } from "@/lib/finance/report-policy";
import { cn } from "@/lib/utils";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { fetchBudget, saveBudget } from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { queryErrorMessage } from "@/src/query-client";
import {
  FinanceButton as Button, Disclosure, FinanceAddRow, FinanceCard, FinanceDivider, FinanceEmpty, FinanceHeadline, FinanceRow,
  FinanceSection, FinanceSheet, PeriodStepper, ProgressBar, money, tabular,
} from "./finance-ui";

type BudgetPanelProps = BudgetMonth & {
  onMonthChange: (period: BudgetMonth) => void;
};

export function FinancesBudgetPanel(props: BudgetPanelProps) {
  return (
    <View className="gap-6">
      <MonthBudgetPanel key={`${props.year}-${props.month}`} {...props} />
      <FinancesGoalsSection />
    </View>
  );
}

function MonthBudgetPanel({ year, month, onMonthChange }: BudgetPanelProps) {
  const period = { year, month };
  const openFinance = useFinancePush();
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const queryKey = ["finances-budget", year, month];
  const query = useQuery({ queryKey, queryFn: () => fetchBudget(year, month), enabled: !offline });
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<BudgetRow | null>(null);
  const [draft, setDraft] = useState("");
  const [picking, setPicking] = useState(false);
  const [preview, setPreview] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const disabled = busy || offline;
  const target = parseDollarInput(draft);
  const prev = shiftBudgetMonth(period, -1);
  const next = shiftBudgetMonth(period, 1);
  const data = query.data;
  const now = new Date();
  const currentMonth = year === now.getUTCFullYear() && month === now.getUTCMonth() + 1;
  const register = (filter?: Parameters<typeof budgetTransactionsQuery>[1]) =>
    openFinance(`/finances/transactions?${budgetTransactionsQuery(period, filter)}`);

  async function save(change: BudgetChange) {
    if (disabled) return false;
    setBusy(true);
    try {
      const summary = await saveBudget(change);
      client.setQueryData(queryKey, summary);
      setEditing(null);
      setPreview(false);
      setSelected([]);
      void invalidateFinanceQueries(client);
      return true;
    } catch (err) {
      Alert.alert("Couldn’t save budget", queryErrorMessage(err, "Check your connection and try again."));
      setSelected([]);
      void query.refetch();
      return false;
    } finally {
      setBusy(false);
    }
  }

  function edit(r: BudgetRow) {
    setPicking(false);
    setEditing(r);
    setDraft(hasBudgetTarget(r) ? String(r.cashPlan) : "");
  }

  const stepper = (
    <PeriodStepper label={budgetMonthLabel(period)} previousDisabled={busy || prev.year < 2000}
      nextDisabled={busy || next.year > 2100} onPrevious={() => onMonthChange(prev)} onNext={() => onMonthChange(next)} />
  );
  const error = query.isError && !offline ? (
    <RetryBanner message="Couldn’t load budget." onPress={() => void query.refetch()} />
  ) : null;
  if (!data) {
    return (
      <View className="gap-4">
        {stepper}
        {error}
        {offline ? <ErrorState variant="offline" compact /> : query.isPending ? <ActivityIndicator /> : null}
      </View>
    );
  }

  const totals = budgetTargets(data);
  const { suggestions } = budgetSections(data);
  const addable = data.rows.filter(r => !hasBudgetTarget(r) && !r.archived);
  const openSuggestions = () => { setSelected([]); setPreview(true); };
  const addTarget = () => addable.length ? setPicking(true) : openFinance("/settings/money/chart-of-accounts");
  const excess = data.cashFlow?.categoryTargetExcess ? (
    <Text variant="secondary" tone="destructive">
      Remaining targets exceed what’s available by {money(data.cashFlow.categoryTargetExcess)}.
    </Text>
  ) : null;

  const groups = (rows: BudgetRow[]) => groupBudgetRows(rows).map(group => (
    <View key={group.name} className="gap-1.5">
      <View className="flex-row items-center justify-between gap-3 px-1">
        <Text variant="caption" weight="semibold">{group.name}</Text>
        {group.rows.length > 1 ? <Text variant="caption" style={tabular}>
          {hasBudgetTarget(group.rows[0]) ? `${money(group.actual)} of ${money(group.planned)}` : money(group.actual)}
        </Text> : null}
      </View>
      <FinanceCard flush>
        {group.rows.map((r, i) => hasBudgetTarget(r) ? (
          <View key={r.categoryId}>
            {i > 0 ? <FinanceDivider /> : null}
            <Pressable accessibilityRole="button"
              accessibilityLabel={`${r.name}, ${money(r.actual)} of ${money(r.cashPlan)}, ${budgetBalance(r.remaining)}`}
              onPress={() => edit(r)} className="gap-2 px-4 py-3.5 active:bg-muted/60">
              <View className="flex-row items-center justify-between gap-3">
                <Text variant="detail" weight="medium" className="min-w-0 flex-1" numberOfLines={1}>
                  {r.name}{r.archived ? " (archived)" : ""}
                </Text>
                <Text variant="secondary" weight="medium" tone={r.remaining < 0 ? "destructive" : "default"} style={tabular}>
                  {budgetBalance(r.remaining)}
                </Text>
              </View>
              <ProgressBar value={r.cashPlan > 0 ? r.actual / r.cashPlan : r.actual > 0 ? 2 : 0} />
              <Text variant="caption" style={tabular}>{money(r.actual)} of {money(r.cashPlan)}</Text>
            </Pressable>
          </View>
        ) : (
          <FinanceRow key={r.categoryId} divider={i > 0} title={r.name} value={money(r.actual)}
            valueDetail={r.archived ? "Archived" : "Set target"} onPress={() => edit(r)} />
        ))}
      </FinanceCard>
    </View>
  ));

  return (
    <View className="gap-6">
      {stepper}
      {error}
      {data.cashFlow ? (
        <BudgetCashFlow flow={data.cashFlow} currentMonth={currentMonth} disabled={disabled} busy={busy}
          onSave={input => save({ ...period, ...input, action: "set_forecast" })}
          onTaxSetup={year <= now.getUTCFullYear() + 1
            ? () => openFinance(`/finances/taxes?year=${year}&section=inputs`) : undefined} />
      ) : null}

      <FinanceSection title="Category targets"
        action={totals.targeted.length && suggestions.length
          ? { label: "Suggestions", accessibilityLabel: "Review suggestions", disabled: busy, onPress: openSuggestions }
          : undefined}>
        {totals.targeted.length ? (
          <>
            <FinanceCard>
              <FinanceHeadline label={totals.remaining < 0 ? "Over budget" : "Left in budget"}
                value={money(Math.abs(totals.remaining))} tone={totals.remaining < 0 ? "destructive" : "default"}
                detail={`${money(totals.actual)} spent of ${money(totals.planned)}`} />
              <ProgressBar value={totals.planned > 0 ? totals.actual / totals.planned : totals.actual > 0 ? 2 : 0} />
              {excess}
            </FinanceCard>
            <View className="gap-4 pt-1">{groups(totals.targeted)}</View>
            {addable.length ? (
              <FinanceCard flush><FinanceAddRow label="Add target" disabled={disabled} onPress={addTarget} /></FinanceCard>
            ) : null}
          </>
        ) : (
          <FinanceCard flush>
            <FinanceEmpty title="No targets yet"
              detail={suggestions.length
                ? "Pearl can suggest monthly targets based on your recent spending."
                : "Set monthly spending targets for the categories you want to track."}>
              {suggestions.length ? (
                <Button label="Review suggested targets" size="sm" disabled={disabled} onPress={openSuggestions} />
              ) : null}
              <Button label={addable.length ? "Add a target" : "Add a spending category"} size="sm"
                variant={suggestions.length ? "secondary" : "primary"} disabled={disabled} onPress={addTarget} />
            </FinanceEmpty>
            {excess ? <View className="px-4 pb-4">{excess}</View> : null}
          </FinanceCard>
        )}
      </FinanceSection>

      {totals.untargeted.length || data.inboxSpent ? (
        <FinanceSection title="Spending without a target">
          {data.inboxSpent ? (
            <FinanceCard flush>
              <FinanceRow title="Uncategorized" subtitle="Transactions that need a category"
                value={money(data.inboxSpent)} onPress={() => register({ inboxOnly: "1" })} />
            </FinanceCard>
          ) : null}
          {totals.untargeted.length ? (
            <Disclosure label={`${money(totals.untargetedActual)} in ${totals.untargeted.length} ${totals.untargeted.length === 1 ? "category" : "categories"}`}
              defaultOpen={!totals.targeted.length}>
              <View className="gap-4">{groups(totals.untargeted)}</View>
            </Disclosure>
          ) : null}
        </FinanceSection>
      ) : null}

      <FinanceSheet open={picking || !!editing} onClose={() => { if (!busy) { setPicking(false); setEditing(null); } }}
        title={editing?.name ?? "Choose a category"}>
        {editing ? <>
          <Text variant="secondary">{editing.groupName} · {money(editing.actual)} spent this month</Text>
          {editing.archived ? null : <>
            <TextField autoFocus={!hasBudgetTarget(editing)} size="compact" label="Monthly target" placeholder="0.00"
              accessibilityLabel={`${editing.name} target in dollars`} keyboardType="decimal-pad"
              value={draft} onChangeText={setDraft} editable={!disabled}
              error={draft && target == null ? "Enter dollars and cents." : null} />
            <Button label="Save target" loading={busy} disabled={disabled || target == null}
              onPress={() => {
                if (target != null) void save({ ...period, action: "set_target", categoryId: editing.categoryId, cashPlan: target });
              }} />
          </>}
          <Button label="View transactions" variant="secondary" disabled={busy}
            onPress={() => { setEditing(null); register({ categoryId: editing.categoryId }); }} />
        </> : groupBudgetRows(addable).map(group => (
          <FinanceSection key={group.name} title={group.name}>
            <FinanceCard flush>
              {group.rows.map((r, i) => (
                <FinanceRow key={r.categoryId} divider={i > 0} title={r.name}
                  value={r.actual ? money(r.actual) : undefined} onPress={() => edit(r)} />
              ))}
            </FinanceCard>
          </FinanceSection>
        ))}
      </FinanceSheet>

      <FinanceSheet open={preview} onClose={() => { if (!busy) setPreview(false); }} title="Suggested targets">
        <Text variant="secondary">Based on your typical spending over the last three months. Choose the targets you want to use.</Text>
        <Button label={selected.length === suggestions.length ? "Clear selection" : "Select all"} size="sm" variant="secondary"
          disabled={disabled}
          onPress={() => setSelected(selected.length === suggestions.length ? [] : suggestions.map(s => s.category.categoryId))} />
        <FinanceCard flush>
          {suggestions.map(({ category: r, suggestion: s }, i) => {
            const checked = selected.includes(r.categoryId);
            return (
              <View key={r.categoryId}>
                {i > 0 ? <FinanceDivider /> : null}
                <Pressable accessibilityRole="checkbox" accessibilityLabel={`${r.name}, ${money(s.cashPlan)}`}
                  accessibilityState={{ checked, disabled }} disabled={disabled}
                  className="min-h-[52px] flex-row items-center gap-3 px-4 py-3 active:bg-muted/60"
                  onPress={() => setSelected(checked ? selected.filter(id => id !== r.categoryId) : [...selected, r.categoryId])}>
                  <View className={cn("size-5 items-center justify-center rounded-md border",
                    checked ? "border-foreground bg-foreground" : "border-border")}>
                    {checked ? <Icon as={CheckIcon} size={13} className="text-background" /> : null}
                  </View>
                  <View className="min-w-0 flex-1">
                    <Text variant="detail" weight="medium" numberOfLines={1}>{r.name}</Text>
                    <Text variant="caption">{hasBudgetTarget(r) ? `Currently ${money(s.previousCashPlan)}` : r.groupName}</Text>
                  </View>
                  <Text variant="detail" weight="medium" style={tabular}>{money(s.cashPlan)}</Text>
                </Pressable>
              </View>
            );
          })}
        </FinanceCard>
        <Button label={selected.length ? `Apply ${selected.length} ${selected.length === 1 ? "target" : "targets"}` : "Apply targets"}
          loading={busy} disabled={disabled || !selected.length}
          onPress={() => void save({ ...period, action: "apply_median_budget", selected: data.suggestions.filter(s => selected.includes(s.categoryId)) })} />
      </FinanceSheet>
    </View>
  );
}
