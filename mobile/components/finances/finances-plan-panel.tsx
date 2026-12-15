import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";
import { useCSSVariable } from "uniwind";

import { HorizontalBarList } from "@/components/finances/horizontal-bar-list";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { useFinancePush } from "@/components/finances/finance-navigation";
import { formatReportMoney, parseDollarInput, sumMoney } from "@/lib/finance/report-policy";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { financesCategoryHref } from "@/src/spend-sankey";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  createMoneyGoal,
  fetchPlanSummary,
  patchMoneyGoal,
  postPlanSummaryAction,
  resolveBillSuggestion,
  upsertFuturePlan,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

/** Forward-looking cash plan for mobile Finances. */
export function FinancesPlanPanel({ year, month }: { year: number; month: number }) {
  const queryClient = useQueryClient();
  const openFinance = useFinancePush();
  const now = new Date();
  const currentMonth = year === now.getFullYear() && month === now.getMonth() + 1;
  const [horizon, setHorizon] = useState<"30" | "90">("30");
  const [busy, setBusy] = useState(false);
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalSetAside, setGoalSetAside] = useState("");
  const [contribution, setContribution] = useState<string | null>(null);
  const { offline } = useNetworkStatus();
  const { ready } = useFinanceState();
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
          next {horizon} days · {due.count} items
          {due.count > upcomingItems.length ? ` · showing first ${upcomingItems.length}` : ""}
        </Text>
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
                · {item.kind}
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
            Suggested bills
          </Text>
          {data.billSuggestions.map((s) => (
            <View key={s.id} style={{ gap: 6 }}>
              <Text variant="body" style={{ color: foregroundColor }}>
                {s.name}
              </Text>
              <Text variant="caption" style={{ color: mutedColor }}>
                {s.amountLabel}/{s.cadence}
                {s.categoryName ? ` · ${s.categoryName}` : ""} · {s.hitCount}{" "}
                charges
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button
                  label="Dismiss"
                  variant="ghost"
                  size="sm"
                  disabled={busy || offline}
                  onPress={() => void save(() => resolveBillSuggestion(s.id, "dismiss"))}
                />
                <Button
                  label="Add bill"
                  variant="secondary"
                  size="sm"
                  disabled={busy || offline}
                  onPress={() => void save(() => resolveBillSuggestion(s.id, "accept"))}
                />
              </View>
            </View>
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
          {currentMonth ? <Button
            label="Apply median"
            variant="ghost"
            size="sm"
            disabled={busy || offline}
            onPress={() => void save(() => postPlanSummaryAction({ action: "apply_median_budget", year, month }))}
          /> : null}
        </View>
        <Text variant="caption" style={{ color: mutedColor }}>
          Planned {data.envelopeTotals.plannedLabel} · spent{" "}
          {data.envelopeTotals.actualLabel} · goals{" "}
          {data.envelopeTotals.goalsSetAsideLabel}
        </Text>
        <HorizontalBarList
          mutedColor={mutedColor}
          foregroundColor={foregroundColor}
          empty="No envelopes this month."
          items={data.envelopes.map((e) => ({
            id: e.categoryId,
            label: `${e.groupName} · ${e.label}`,
            value: Math.max(e.cashPlan, Math.abs(e.cashActual)),
            valueLabel: `${e.cashActualLabel} / ${e.cashPlanLabel}`,
            onSelect: () => openFinance(financesCategoryHref({ year, month, categoryId: e.categoryId })),
          }))}
        />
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
