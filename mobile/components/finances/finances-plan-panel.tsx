import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";
import { useCSSVariable } from "uniwind";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { useFinancePush } from "@/components/finances/finance-navigation";
import { BillFields } from "@/components/finances/spend-bills-section";
import type { BillSuggestionAction, BillSuggestionPayload } from "@/lib/finance/bill-input";
import { formatReportMoney, parseDollarInput, sumMoney } from "@/lib/finance/report-policy";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  createMoneyGoal,
  fetchPlanSummary,
  patchMoneyGoal,
  resolveBillSuggestion,
  upsertFuturePlan,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

function BillPrediction({ suggestion: s, categories, disabled, save }: {
  suggestion: BillSuggestionPayload;
  categories: { id: string; label: string }[];
  disabled: boolean;
  save: (write: () => Promise<unknown>) => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState(String(s.amount));
  const [nextDate, setNextDate] = useState(s.nextDate?.slice(0, 10) ?? "");
  const [cadence, setCadence] = useState(s.cadence);
  const [categoryId, setCategoryId] = useState(s.categoryId ?? "");
  const dollars = parseDollarInput(amount);
  const act = (action: BillSuggestionAction) => save(async () => {
    await resolveBillSuggestion(s.id, { ...action, revision: s.revision });
    setEditing(false);
  });
  return (
    <View className="gap-2">
      <Text variant="body" weight="medium">{s.name} · {s.amountLabel} {s.cadence.replace("_", "-")}</Text>
      <Text variant="caption" tone="muted">
        {s.estimated ? "Estimate" : "Suggestion only · not forecast"}
        {s.nextDateLabel ? ` · next ${s.nextDateLabel}` : ""}
        {s.categoryName ? ` · ${s.categoryName}` : ""}
      </Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}>
        <Text variant="caption" tone="muted">
          {s.hitCount} charges{s.lastSeenLabel ? ` · last ${s.lastSeenLabel}` : ""} · {expanded ? "Hide" : "View"}
        </Text>
      </Pressable>
      {expanded ? s.samples?.map((t) => (
        <Text key={t.id} variant="caption" tone="muted">{t.dateLabel} · {t.amountLabel}</Text>
      )) : null}
      {editing ? <>
        <BillFields amount={amount} setAmount={setAmount} nextDate={nextDate} setNextDate={setNextDate}
          cadence={cadence} setCadence={setCadence} categoryId={categoryId} setCategoryId={setCategoryId}
          options={categories} recurring />
        <View className="flex-row flex-wrap gap-2">
          <Button size="sm" label="Save estimate" disabled={disabled || !dollars || !nextDate}
            onPress={() => dollars && void act({ action: "edit",
              changes: { amount: dollars, nextDate, cadence, categoryId: categoryId || null } })} />
          <Button size="sm" label="Cancel" variant="ghost" onPress={() => setEditing(false)} />
        </View>
      </> : (
        <View className="flex-row flex-wrap gap-1">
          <Button size="sm" label="Confirm" disabled={disabled} onPress={() => void act({ action: "accept" })} />
          <Button size="sm" label="Edit" variant="secondary" disabled={disabled} onPress={() => {
            setAmount(String(s.amount)); setNextDate(s.nextDate.slice(0, 10)); setCadence(s.cadence);
            setCategoryId(s.categoryId ?? ""); setEditing(true);
          }} />
          <Button size="sm" label="Skip once" variant="ghost" disabled={disabled} onPress={() => void act({ action: "skip" })} />
          <Button size="sm" label="Dismiss" variant="ghost" disabled={disabled} onPress={() => void act({ action: "dismiss" })} />
        </View>
      )}
    </View>
  );
}

/** Forward-looking cash plan for mobile Finances. */
export function FinancesPlanPanel({ year, month }: { year: number; month: number }) {
  const queryClient = useQueryClient();
  const openFinance = useFinancePush();
  const [horizon, setHorizon] = useState<"30" | "90">("30");
  const [busy, setBusy] = useState(false);
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalSetAside, setGoalSetAside] = useState("");
  const [contribution, setContribution] = useState<string | null>(null);
  const { offline } = useNetworkStatus();
  const { ready, pending } = useFinanceState();
  const manualUnavailable = offline && !ready;
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const borderColor = useCSSVariable("--color-border") as string | undefined;

  const query = useQuery({
    queryKey: queryKeys.financesPlanSummary(year, month),
    queryFn: () => fetchPlanSummary(year, month),
    enabled: !offline,
  });

  const data = query.data;
  const error = query.error
    ? queryErrorMessage(query.error, "Failed to load cash plan.")
    : null;
  const showErrorBanner = showQueryErrorBanner(offline, query.error);

  const save = async (write: () => Promise<unknown>) => {
    if (manualUnavailable || busy) return;
    setBusy(true);
    try {
      await write();
      await invalidateFinanceQueries(queryClient);
    } catch (cause) {
      Alert.alert("Couldn’t save", queryErrorMessage(cause, "Check your connection and try again."));
    } finally {
      setBusy(false);
    }
  };

  const refresh = () => query.refetch();

  if (query.isLoading && !data) {
    return (
      <View style={{ paddingVertical: 24, alignItems: "center" }}>
        <ActivityIndicator />
      </View>
    );
  }

  if (offline && !data) {
    return <ErrorState variant="offline" compact />;
  }

  if (showErrorBanner && error && !data) {
    return <RetryBanner message={error} onPress={() => void refresh()} />;
  }

  if (error && !data) {
    return (
      <ErrorState
        compact
        title="Could not load cash plan"
        message={error}
        onRetry={() => void refresh()}
        retrying={query.isRefetching}
      />
    );
  }

  if (!data) return null;

  const contributionText = contribution ?? String(data.future.plan.monthlyContribution);
  const due =
    horizon === "30" ? data.upcomingNext30Days : data.upcomingNext90Days;
  const upcomingItems = data.upcoming.filter((item) => item.date).slice(0, due.count);
  const billCategories = (data.lifestyle?.rows ?? []).filter((r) => r.groupKind === "lifestyle")
    .map((r) => ({ id: r.categoryId, label: `${r.groupName} · ${r.categoryName}` }));

  return (
    <View style={{ gap: 20 }}>
      {showErrorBanner && error ? (
        <RetryBanner message={error} onPress={() => void refresh()} />
      ) : null}
      <View style={{ gap: 8 }}>
        <Text variant="secondary" style={{ color: mutedColor }}>
          Coming up
        </Text>
        <Text
          variant="title"
          style={{ color: foregroundColor, fontVariant: ["tabular-nums"] }}
        >
          {due.totalLabel}
        </Text>
        <Text variant="caption" style={{ color: mutedColor }}>
          next {horizon} days · {due.count} {due.count === 1 ? "item" : "items"}
          {due.count > upcomingItems.length ? ` · showing first ${upcomingItems.length}` : ""}
        </Text>
        {due.estimatedCount ? (
          <Text variant="caption" tone="muted">Includes {due.estimatedTotalLabel} in estimated bills</Text>
        ) : null}
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["30", "90"] as const).map((h) => (
            <Pressable
              key={h}
              onPress={() => setHorizon(h)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 6,
                borderWidth: 1,
                borderColor,
                backgroundColor: horizon === h ? foregroundColor : undefined,
              }}
            >
              <Text
                variant="caption"
                style={{
                  color: horizon === h ? backgroundColor : mutedColor,
                }}
              >
                {h}d
              </Text>
            </Pressable>
          ))}
        </View>
        {upcomingItems.map((item) => (
          <View
            key={item.id}
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <Text
              variant="body"
              style={{ flex: 1, color: foregroundColor }}
              numberOfLines={2}
            >
              {item.title}
              <Text variant="caption" style={{ color: mutedColor }}>
                {" "}
                · {item.estimated ? "Estimated bill" : item.kind}
                {item.dateLabel ? ` · ${item.dateLabel}` : ""}
              </Text>
            </Text>
            <Text
              variant="body"
              style={{ color: foregroundColor, fontVariant: ["tabular-nums"] }}
            >
              {item.amountLabel ?? "—"}
            </Text>
          </View>
        ))}
      </View>

      {data.billSuggestions.length > 0 ? (
        <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: borderColor, paddingTop: 16 }}>
          <Text variant="secondary" style={{ color: mutedColor }}>
            Recurring charges
          </Text>
          {offline || (ready && pending) ? (
            <Text variant="caption" tone="muted">Review predictions once your transactions have synced.</Text>
          ) : null}
          {data.billSuggestions.map((s) => (
            <BillPrediction key={s.revision ?? s.id} suggestion={s} categories={billCategories}
              disabled={busy || offline || (ready && pending) || !s.revision} save={save} />
          ))}
        </View>
      ) : null}

      <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: borderColor, paddingTop: 16 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Text variant="body" style={{ color: foregroundColor }}>
            {data.monthLabel}
          </Text>
          <Button
            label="Open budget"
            variant="ghost"
            size="sm"
            onPress={() => openFinance(`/finances?tab=budget&year=${year}&month=${month}`)}
          />
        </View>
        <Text variant="caption" style={{ color: mutedColor }}>
          Planned {data.envelopeTotals.plannedLabel} · spent{" "}
          {data.envelopeTotals.actualLabel} · goals{" "}
          {data.envelopeTotals.goalsSetAsideLabel}
        </Text>
      </View>

      <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: borderColor, paddingTop: 16 }}>
        <Text variant="secondary" style={{ color: mutedColor }}>
          Save for / want
        </Text>
        {data.goals.map((g) => (
          <View key={g.id} style={{ gap: 6 }}>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <Text variant="body" style={{ color: foregroundColor, flex: 1 }}>
                {g.name}
              </Text>
              <Text
                variant="caption"
                style={{ color: mutedColor, fontVariant: ["tabular-nums"] }}
              >
                {formatReportMoney(g.fundedAmount)} / {formatReportMoney(g.targetAmount)}
              </Text>
            </View>
            <View
              style={{
                height: 6,
                borderRadius: 999,
                backgroundColor: borderColor,
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  width: `${g.progressPercent}%`,
                  height: "100%",
                  backgroundColor: foregroundColor,
                }}
              />
            </View>
            <Button
              label={g.fundedAmount >= g.targetAmount ? "Funded" :
                `+${formatReportMoney(Math.min(100, g.targetAmount - g.fundedAmount))} funded`}
              variant="secondary"
              size="sm"
              disabled={busy || manualUnavailable || g.fundedAmount >= g.targetAmount}
              onPress={() => void save(() => patchMoneyGoal(g.id, {
                fundedAmount: Math.min(g.targetAmount, sumMoney([g.fundedAmount, 100])),
              }))}
            />
          </View>
        ))}
        <TextField
          size="compact"
          placeholder="Goal name"
          value={goalName}
          onChangeText={setGoalName}
        />
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TextField
            size="compact"
            placeholder="Target $"
            keyboardType="decimal-pad"
            value={goalTarget}
            onChangeText={setGoalTarget}
            style={{ flex: 1 }}
          />
          <TextField
            size="compact"
            placeholder="$/mo"
            keyboardType="decimal-pad"
            value={goalSetAside}
            onChangeText={setGoalSetAside}
            style={{ width: 88 }}
          />
        </View>
        <Button
          label="Add goal"
          variant="primary"
          size="inline"
          loading={busy}
          disabled={manualUnavailable || busy}
          onPress={() => {
            const target = parseDollarInput(goalTarget);
            const monthlySetAside = parseDollarInput(goalSetAside.trim() || "0");
            if (!goalName.trim() || !target || monthlySetAside == null) {
              Alert.alert("Check goal", "Enter a name, positive target and valid monthly amount.");
              return;
            }
            void save(async () => {
              await createMoneyGoal({ name: goalName.trim(), targetAmount: target, monthlySetAside });
              setGoalName("");
              setGoalTarget("");
              setGoalSetAside("");
            });
          }}
        />
      </View>

      <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: borderColor, paddingTop: 16 }}>
        <Text variant="secondary" style={{ color: mutedColor }}>
          Longer term
        </Text>
        <Text variant="body" style={{ color: foregroundColor }}>
          Nest egg {data.future.portfolio.requiredNestEggLabel}
        </Text>
        <Text variant="caption" style={{ color: mutedColor }}>
          Funded {data.future.portfolio.fundedPercentLabel} · gap{" "}
          {data.future.portfolio.gapLabel}
        </Text>
        <TextField
          size="compact"
          placeholder="Monthly contribute"
          keyboardType="decimal-pad"
          value={contributionText}
          onChangeText={setContribution}
        />
        <Button
          label="Save projection"
          variant="primary"
          size="inline"
          loading={busy}
          disabled={manualUnavailable || busy}
          onPress={() => {
            const monthlyContribution = parseDollarInput(contributionText);
            if (monthlyContribution == null) {
              Alert.alert("Check contribution", "Enter a non-negative monthly contribution.");
              return;
            }
            void save(async () => {
              await upsertFuturePlan({ monthlyContribution, strategyKey: data.future.plan.strategyKey });
              setContribution(null);
            });
          }}
        />
      </View>
    </View>
  );
}
