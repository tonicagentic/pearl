import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFinancePush } from "@/components/finances/finance-navigation";
import { ExpectedIncomeCard, LeftToSpendCard } from "@/components/finances/finances-budget-cash-flow";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { IconButton } from "@/components/ui/icon-button";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/icons";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  budgetBalance, budgetMonthLabel, budgetSections, budgetTransactionsQuery, shiftBudgetMonth,
  type BudgetChange, type BudgetMonth, type BudgetRow,
} from "@/lib/finance/budget-contract";
import { formatReportMoney as money, parseDollarInput } from "@/lib/finance/report-policy";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { fetchBudget, saveBudget } from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { queryErrorMessage } from "@/src/query-client";

type BudgetPanelProps = BudgetMonth & {
  onMonthChange: (period: BudgetMonth) => void;
};

export function FinancesBudgetPanel(props: BudgetPanelProps) {
  return <MonthBudgetPanel key={`${props.year}-${props.month}`} {...props} />;
}

function MonthBudgetPanel({ year, month, onMonthChange }: BudgetPanelProps) {
  const period = { year, month };
  const openFinance = useFinancePush();
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const queryKey = ["finances-budget", year, month];
  const query = useQuery({ queryKey, queryFn: () => fetchBudget(year, month), enabled: !offline });
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState("");
  const [draft, setDraft] = useState("");
  const [expanded, setExpanded] = useState<boolean>();
  const [preview, setPreview] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const disabled = busy || offline;
  const target = parseDollarInput(draft);
  const prev = shiftBudgetMonth(period, -1);
  const next = shiftBudgetMonth(period, 1);
  const data = query.data;
  const now = new Date();
  const currentMonth = year === now.getUTCFullYear() && month === now.getUTCMonth() + 1;
  const sections = data && budgetSections(data);
  const showUnused = expanded ?? !sections?.active.length;
  const register = (filter?: Parameters<typeof budgetTransactionsQuery>[1]) =>
    openFinance(`/finances/transactions?${budgetTransactionsQuery(period, filter)}`);

  async function save(change: BudgetChange) {
    if (disabled) return false;
    setBusy(true);
    try {
      const summary = await saveBudget(change);
      client.setQueryData(queryKey, summary);
      setEditing("");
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

  function row(r: BudgetRow) {
    return (
      <View key={r.categoryId} className="border-border gap-2 border-t py-3">
        <View className="flex-row items-center justify-between gap-3">
          <Pressable
            accessibilityRole="link" accessibilityLabel={`View ${r.name} transactions, ${money(r.actual)}`}
            className="flex-1 gap-1 active:opacity-70" onPress={() => register({ categoryId: r.categoryId })}
          >
            <Text variant="body" weight="medium">{r.name}{r.archived ? " · Archived" : ""}</Text>
            <Text variant="caption" tone="muted">{r.groupName} · {money(r.actual)} spent</Text>
          </Pressable>
          <Pressable
            className="min-h-11 items-end justify-center gap-1 active:opacity-70"
            accessibilityRole="button" accessibilityLabel={`Edit ${r.name} target, ${money(r.cashPlan)}`}
            disabled={disabled || r.archived}
            onPress={() => {
              setEditing(r.categoryId);
              setDraft(r.cashPlan || r.reviewed ? String(r.cashPlan) : "");
              setPreview(false);
            }}
          >
            <Text variant="body" className={r.archived ? "" : "underline"}>
              {r.cashPlan || r.reviewed || r.archived ? `${money(r.cashPlan)} target` : "Set target"}
            </Text>
            {r.cashPlan || r.actual || r.reviewed ? (
              <Text variant="caption" className={r.remaining < 0 ? "text-destructive" : "text-muted-foreground"}>
                {budgetBalance(r.remaining)}
              </Text>
            ) : null}
          </Pressable>
        </View>
        {editing === r.categoryId ? (
          <View className="flex-row items-center gap-2">
            <TextField autoFocus size="compact" containerClassName="flex-1" placeholder="0.00"
              accessibilityLabel={`${r.name} target in dollars`} keyboardType="decimal-pad"
              value={draft} onChangeText={setDraft} editable={!disabled}
              error={draft && target == null ? "Enter dollars and cents." : null} />
            <Button label="Save" size="sm" disabled={disabled || target == null}
              onPress={() => {
                if (target != null) void save({ ...period, action: "set_target", categoryId: r.categoryId, cashPlan: target });
              }} />
            <Button label="Cancel" size="sm" variant="ghost" disabled={busy} onPress={() => setEditing("")} />
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View className="gap-4">
      <View className="flex-row items-center justify-between">
        <IconButton icon={ChevronLeftIcon} label="Previous month" size="sm"
          disabled={busy || prev.year < 2000} onPress={() => onMonthChange(prev)} />
        <Text variant="label" weight="semibold">{budgetMonthLabel(period)}</Text>
        <IconButton icon={ChevronRightIcon} label="Next month" size="sm"
          disabled={busy || next.year > 2100} onPress={() => onMonthChange(next)} />
      </View>
      {query.isError && !offline ? (
        <RetryBanner message="Couldn’t load budget." onPress={() => void query.refetch()} />
      ) : null}
      {!data || !sections ? (
        offline ? <ErrorState variant="offline" compact /> : query.isPending ? <ActivityIndicator /> : null
      ) : (
        <>
          {data.cashFlow ? (
            <>
              <ExpectedIncomeCard flow={data.cashFlow} disabled={disabled} busy={busy}
                onSave={input => save({ ...period, ...input, action: "set_forecast" })} />
              <LeftToSpendCard flow={data.cashFlow} currentMonth={currentMonth}
                onTaxSetup={year <= now.getUTCFullYear() + 1
                  ? () => openFinance(`/settings/money/taxes?year=${year}&section=inputs`) : undefined} />
            </>
          ) : null}
          <View className="gap-2 rounded-2xl border border-border p-4">
            <Text variant="label" weight="semibold">Category targets</Text>
            <Text variant="title" className={data.remaining < 0 ? "text-destructive" : ""}>{budgetBalance(data.remaining)}</Text>
            <Pressable accessibilityRole="link" onPress={() => register()} hitSlop={6}>
              <Text variant="body">{money(data.actual)} spent · {money(data.planned)} targeted</Text>
            </Pressable>
            <Text variant="caption" tone="muted">All accounts · posted USD, net of refunds</Text>
            {data.cashFlow?.categoryTargetExcess ? (
              <Text variant="secondary" className="text-destructive">
                Remaining targets exceed what’s available by {money(data.cashFlow.categoryTargetExcess)}.
              </Text>
            ) : null}
          </View>
          <Pressable accessibilityRole="link" onPress={() => register({ inboxOnly: "1" })} hitSlop={6}>
            <Text variant="secondary" tone="muted">Inbox · {money(data.inboxSpent)} outside category targets</Text>
          </Pressable>
          <Button variant="ghost" size="sm" disabled={busy}
            label={preview ? "Close suggestions" : `Review suggestions (${sections.suggestions.length})`}
            onPress={() => { setPreview(!preview); setSelected([]); setEditing(""); }} />
          {preview ? (
            <View className="gap-3">
              <Text variant="caption" tone="muted">
                {sections.suggestions.length ? "Median net spend over the previous three months. Only selected targets will change."
                  : "No different targets with spending history in all three previous months."}
              </Text>
              {sections.suggestions.map(({ category: r, suggestion: s }) => {
                const checked = selected.includes(r.categoryId);
                return (
                  <Pressable key={r.categoryId} accessibilityRole="checkbox" accessibilityState={{ checked }}
                    disabled={disabled} className="min-h-11 flex-row items-center gap-2 active:opacity-70"
                    onPress={() => setSelected(checked ? selected.filter(id => id !== r.categoryId) : [...selected, r.categoryId])}>
                    <Text variant="body">{checked ? "☑" : "☐"}</Text>
                    <Text variant="body" className="flex-1">{r.name}{r.reviewed ? " · Manual" : ""}</Text>
                    <Text variant="secondary">{money(s.previousCashPlan)} → {money(s.cashPlan)}</Text>
                  </Pressable>
                );
              })}
              {sections.suggestions.length ? (
                <Button label={`Apply selected (${selected.length})`} size="sm" disabled={disabled || !selected.length}
                  onPress={() => void save({ ...period, action: "apply_median_budget", selected: data.suggestions.filter(s => selected.includes(s.categoryId)) })} />
              ) : null}
            </View>
          ) : null}
          <View>
            {sections.active.map(row)}
            {sections.unused.length ? (
              <Button variant="ghost" label={`${showUnused ? "Hide" : "Show"} other categories (${sections.unused.length})`}
                onPress={() => setExpanded(!showUnused)} />
            ) : null}
            {showUnused ? sections.unused.map(row) : null}
            {!data.rows.length ? <Button variant="ghost" label="Add a spending category"
              onPress={() => openFinance("/settings/money/chart-of-accounts")} /> : null}
          </View>
        </>
      )}
    </View>
  );
}
