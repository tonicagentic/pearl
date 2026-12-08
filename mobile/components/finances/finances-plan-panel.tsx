import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  TextInput,
  View,
} from "react-native";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { HorizontalBarList } from "@/components/finances/horizontal-bar-list";
import { Text } from "@/components/ui/text";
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
export function FinancesPlanPanel() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [horizon, setHorizon] = useState<"30" | "90">("30");
  const [busy, setBusy] = useState(false);
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalSetAside, setGoalSetAside] = useState("");
  const [contribution, setContribution] = useState("");
  const { offline } = useNetworkStatus();
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;
  const borderColor = useCSSVariable("--color-border") as string | undefined;

  const query = useQuery({
    queryKey: queryKeys.financesPlanSummary(year, month),
    queryFn: () => fetchPlanSummary(year, month),
    placeholderData: keepPreviousData,
    enabled: !offline,
  });

  const data = query.data;
  const error = queryErrorMessage(query.error);

  const shiftMonth = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth() + 1);
  };

  const refresh = () => query.refetch();

  if (query.isLoading && !data) {
    return (
      <View style={{ paddingVertical: 24, alignItems: "center" }}>
        <ActivityIndicator />
      </View>
    );
  }

  if (error && !data) {
    showQueryErrorBanner(error);
    return (
      <Text variant="secondary" style={{ color: mutedColor }}>
        {error}
      </Text>
    );
  }

  if (!data) return null;

  if (!contribution && data.future.plan.monthlyContribution) {
    // sync once when data arrives
  }

  const due =
    horizon === "30" ? data.upcomingNext30Days : data.upcomingNext90Days;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end =
    today.getTime() + (horizon === "30" ? 30 : 90) * 24 * 60 * 60 * 1000;
  const upcomingItems = data.upcoming.filter((item) => {
    if (!item.date) return horizon === "90";
    const t = new Date(item.date).getTime();
    return t >= today.getTime() && t <= end;
  });

  return (
    <View style={{ gap: 20 }}>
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
                  color: horizon === h ? "#fff" : mutedColor,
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
                <Pressable
                  disabled={busy}
                  onPress={() => {
                    setBusy(true);
                    void resolveBillSuggestion(s.id, "dismiss")
                      .then(() => refresh())
                      .finally(() => setBusy(false));
                  }}
                >
                  <Text variant="caption" style={{ color: mutedColor }}>
                    Dismiss
                  </Text>
                </Pressable>
                <Pressable
                  disabled={busy}
                  onPress={() => {
                    setBusy(true);
                    void resolveBillSuggestion(s.id, "accept")
                      .then(() => refresh())
                      .finally(() => setBusy(false));
                  }}
                >
                  <Text variant="caption" style={{ color: foregroundColor }}>
                    Add bill
                  </Text>
                </Pressable>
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
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Pressable onPress={() => shiftMonth(-1)}>
              <Text style={{ color: mutedColor }}>‹</Text>
            </Pressable>
            <Text variant="body" style={{ color: foregroundColor }}>
              {data.monthLabel}
            </Text>
            <Pressable onPress={() => shiftMonth(1)}>
              <Text style={{ color: mutedColor }}>›</Text>
            </Pressable>
          </View>
          <Pressable
            disabled={busy}
            onPress={() => {
              setBusy(true);
              void postPlanSummaryAction({
                action: "apply_median_budget",
                year,
                month,
              })
                .then(() => refresh())
                .finally(() => setBusy(false));
            }}
          >
            <Text variant="caption" style={{ color: mutedColor }}>
              Apply median
            </Text>
          </Pressable>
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
            value: Math.max(e.cashPlan, e.cashActual),
            valueLabel: `${e.cashActualLabel} / ${e.cashPlanLabel}`,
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
                {g.fundedAmountLabel} / {g.targetAmountLabel}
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
            <Pressable
              disabled={busy}
              onPress={() => {
                setBusy(true);
                void patchMoneyGoal(g.id, {
                  fundedAmount: g.fundedAmount + 100,
                })
                  .then(() => refresh())
                  .finally(() => setBusy(false));
              }}
            >
              <Text variant="caption" style={{ color: mutedColor }}>
                +$100 funded
              </Text>
            </Pressable>
          </View>
        ))}
        <TextInput
          placeholder="Goal name"
          placeholderTextColor={mutedColor}
          value={goalName}
          onChangeText={setGoalName}
          style={{
            borderWidth: 1,
            borderColor,
            borderRadius: 8,
            paddingHorizontal: 10,
            paddingVertical: 8,
            color: foregroundColor,
          }}
        />
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TextInput
            placeholder="Target $"
            placeholderTextColor={mutedColor}
            keyboardType="decimal-pad"
            value={goalTarget}
            onChangeText={setGoalTarget}
            style={{
              flex: 1,
              borderWidth: 1,
              borderColor,
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
              color: foregroundColor,
            }}
          />
          <TextInput
            placeholder="$/mo"
            placeholderTextColor={mutedColor}
            keyboardType="decimal-pad"
            value={goalSetAside}
            onChangeText={setGoalSetAside}
            style={{
              width: 88,
              borderWidth: 1,
              borderColor,
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
              color: foregroundColor,
            }}
          />
        </View>
        <Pressable
          disabled={busy}
          onPress={() => {
            const target = Number(goalTarget);
            if (!goalName.trim() || !Number.isFinite(target)) return;
            setBusy(true);
            void createMoneyGoal({
              name: goalName.trim(),
              targetAmount: target,
              monthlySetAside: Number(goalSetAside) || 0,
            })
              .then(() => {
                setGoalName("");
                setGoalTarget("");
                setGoalSetAside("");
                return refresh();
              })
              .finally(() => setBusy(false));
          }}
        >
          <Text variant="body" style={{ color: foregroundColor }}>
            Add goal
          </Text>
        </Pressable>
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
        <TextInput
          placeholder="Monthly contribute"
          placeholderTextColor={mutedColor}
          keyboardType="decimal-pad"
          value={contribution}
          onChangeText={setContribution}
          onFocus={() => {
            if (!contribution) {
              setContribution(String(data.future.plan.monthlyContribution || ""));
            }
          }}
          style={{
            borderWidth: 1,
            borderColor,
            borderRadius: 8,
            paddingHorizontal: 10,
            paddingVertical: 8,
            color: foregroundColor,
          }}
        />
        <Pressable
          disabled={busy}
          onPress={() => {
            setBusy(true);
            void upsertFuturePlan({
              monthlyContribution: Number(contribution) || 0,
              strategyKey: data.future.plan.strategyKey,
            })
              .then(() => refresh())
              .finally(() => setBusy(false));
          }}
        >
          <Text variant="body" style={{ color: foregroundColor }}>
            Save projection
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
