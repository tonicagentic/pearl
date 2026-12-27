import { useState } from "react";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { parseDollarInput, sumMoney } from "@/lib/finance/report-policy";
import { createMoneyGoal, patchMoneyGoal, upsertFuturePlan, type PlanSummaryPayload } from "@/src/finances-client";
import {
  FinanceButton as Button, AmountRow, FinanceAddRow, FinanceCard, FinanceDivider, FinanceEmpty, FinanceSection, FinanceSheet,
  ProgressBar, confirmAction, money, tabular,
} from "./finance-ui";
import { PlanStatus, usePlanSummary } from "./finances-plan-panel";

type Goal = PlanSummaryPayload["goals"][number];

/** Savings goals and the long-term projection. */
export function FinancesGoalsSection() {
  // Goals are independent of the budget month, so always read the current plan.
  const [{ year, month }] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  });
  const { query, save, busy, offline, unavailable } = usePlanSummary(year, month);
  const [sheet, setSheet] = useState<"new" | "future" | Goal | null>(null);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [monthly, setMonthly] = useState("");
  const data = query.data;
  const status = <PlanStatus query={query} offline={offline} label="goals" />;
  if (!data) return <FinanceSection title="Goals">{status}</FinanceSection>;

  const goal = typeof sheet === "object" ? sheet : null;
  const dollars = parseDollarInput(amount);
  const perMonth = parseDollarInput(monthly.trim() || "0");
  const disabled = busy || unavailable;
  const open = (next: NonNullable<typeof sheet>) => {
    setName("");
    setAmount(next === "future" ? String(data.future.plan.monthlyContribution) : "");
    setMonthly(typeof next === "object" ? String(next.monthlySetAside) : "");
    setSheet(next);
  };
  const submit = async (write: () => Promise<unknown>) => {
    if (await save(write)) setSheet(null);
  };
  const { future } = data;

  return (
    <View className="gap-6">
      {status}
      <FinanceSection title="Goals">
        <FinanceCard flush>
          {data.goals.length === 0 ? (
            <FinanceEmpty title="No goals yet" detail="Set aside money each month for something you’re saving for." />
          ) : data.goals.map((g, i) => (
            <View key={g.id}>
              {i > 0 ? <FinanceDivider /> : null}
              <Pressable accessibilityRole="button" accessibilityLabel={`${g.name}, ${money(g.fundedAmount)} of ${money(g.targetAmount)}`}
                disabled={unavailable} onPress={() => open(g)} className="gap-2 px-4 py-3.5 active:bg-muted/60">
                <View className="flex-row items-center justify-between gap-3">
                  <Text variant="detail" weight="medium" className="min-w-0 flex-1" numberOfLines={1}>{g.name}</Text>
                  <Text variant="secondary" tone="default" style={tabular}>{money(g.fundedAmount)} of {money(g.targetAmount)}</Text>
                </View>
                <ProgressBar value={Math.min(1, g.progressPercent / 100)} />
                <Text variant="caption">
                  {g.fundedAmount >= g.targetAmount ? "Fully funded" : g.monthlySetAside > 0
                    ? `${money(g.monthlySetAside)} set aside each month` : "No monthly set-aside"}
                </Text>
              </Pressable>
            </View>
          ))}
          <FinanceAddRow label="Add goal" divider disabled={unavailable} onPress={() => open("new")} />
        </FinanceCard>
      </FinanceSection>

      <FinanceSection title="Long-term outlook" action={{ label: "Edit", accessibilityLabel: "Edit monthly contribution",
        disabled: unavailable, onPress: () => open("future") }}>
        <FinanceCard>
          <AmountRow label="Target savings" value={future.portfolio.requiredNestEggLabel} strong />
          <AmountRow label="Funded so far" value={future.portfolio.fundedPercentLabel} />
          <AmountRow label="Still needed" value={future.portfolio.gapLabel} />
          <AmountRow label="Monthly contribution" value={money(future.plan.monthlyContribution)} />
          {future.projection?.endingRealLabel ? (
            <AmountRow label={`Projected in ${future.plan.horizonYears} years`} value={future.projection.endingRealLabel}
              detail="In today’s dollars" />
          ) : null}
        </FinanceCard>
      </FinanceSection>

      <FinanceSheet open={sheet === "new"} onClose={() => setSheet(null)} title="New goal">
        <TextField label="Name" accessibilityLabel="Goal name" size="compact" placeholder="Emergency fund"
          value={name} onChangeText={setName} />
        <TextField label="Target amount" accessibilityLabel="Target amount" size="compact" placeholder="0.00"
          keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
        <TextField label="Monthly set-aside (optional)" accessibilityLabel="Monthly set-aside" size="compact"
          placeholder="0.00" keyboardType="decimal-pad" value={monthly} onChangeText={setMonthly} />
        <Button label="Add goal" loading={busy} disabled={disabled || !name.trim() || !dollars || perMonth == null}
          onPress={() => dollars && perMonth != null && void submit(() =>
            createMoneyGoal({ name: name.trim(), targetAmount: dollars, monthlySetAside: perMonth }))} />
      </FinanceSheet>

      <FinanceSheet open={!!goal} onClose={() => setSheet(null)} title={goal?.name ?? "Goal"}>
        {goal ? <>
          <Text variant="secondary">{money(goal.fundedAmount)} of {money(goal.targetAmount)} saved</Text>
          <TextField label="Add to savings" accessibilityLabel="Add to savings" size="compact" placeholder="0.00"
            keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
          <TextField label="Monthly set-aside" accessibilityLabel="Monthly set-aside" size="compact"
            keyboardType="decimal-pad" value={monthly} onChangeText={setMonthly} />
          <Button label="Save goal" loading={busy}
            disabled={disabled || perMonth == null || (!!amount.trim() && dollars == null)}
            onPress={() => perMonth != null && void submit(() => patchMoneyGoal(goal.id, {
              monthlySetAside: perMonth,
              ...(dollars ? { fundedAmount: Math.min(goal.targetAmount, sumMoney([goal.fundedAmount, dollars])) } : {}),
            }))} />
          <Button label="Archive goal" variant="ghost" disabled={disabled}
            onPress={() => confirmAction("Archive goal?", goal.name, "Archive",
              () => void submit(() => patchMoneyGoal(goal.id, { isActive: false })))} />
        </> : null}
      </FinanceSheet>

      <FinanceSheet open={sheet === "future"} onClose={() => setSheet(null)} title="Monthly contribution" fit>
        <TextField label="Amount per month" accessibilityLabel="Monthly contribution" size="compact"
          keyboardType="decimal-pad" value={amount} onChangeText={setAmount}
          helperText="Used to project your long-term savings." />
        <Button label="Save" loading={busy} disabled={disabled || dollars == null}
          onPress={() => dollars != null && void submit(() =>
            upsertFuturePlan({ monthlyContribution: dollars, strategyKey: future.plan.strategyKey }))} />
      </FinanceSheet>
    </View>
  );
}
