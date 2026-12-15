import { useState } from "react";
import { Pressable, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { TextField } from "@/components/ui/text-field";
import { Text } from "@/components/ui/text";
import { parseDollarInput, validBillDate } from "@/lib/finance/report-policy";
import { useFinanceState } from "@/src/offline/finance-query";
import {
  createFinanceBill,
  patchFinanceBill,
  type MonthSpendSummary,
} from "@/src/finances-client";

const CADENCES = [
  { value: "monthly", label: "Monthly" },
  { value: "weekly", label: "Weekly" },
  { value: "quarterly", label: "Quarterly" },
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
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;
  const { offline, ready } = useFinanceState();
  const unavailable = offline && !ready;
  const bills = summary.bills;
  const options = summary.billCategoryOptions ?? [];
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [cadence, setCadence] = useState("monthly");
  const [nextDate, setNextDate] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  function closeForm() {
    setName("");
    setAmount("");
    setCategoryId("");
    setNextDate("");
    setCadence("monthly");
    setEditing(null);
    setShowAdd(false);
  }

  const onAdd = async () => {
    const trimmed = name.trim();
    const amt = parseDollarInput(amount);
    if (!trimmed || !categoryId || !amt || !validBillDate(nextDate)) {
      setError("Enter a name, positive amount, category and a valid date or leave the date blank.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const values = {
        name: trimmed,
        categoryId,
        amount: amt,
        cadence,
        nextDate: nextDate || null,
      };
      if (editing) await patchFinanceBill(editing, values);
      else await createFinanceBill(values);
      closeForm();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save bill.");
    } finally {
      setBusy(false);
    }
  };

  const onArchive = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await patchFinanceBill(id, { isActive: false });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not archive bill.");
    } finally {
      setBusy(false);
    }
  };

  if (!bills) return <Text variant="secondary" tone="muted">Bill data unavailable.</Text>;

  return (
    <View className="border-border/50 bg-card gap-3 rounded-[24px] border p-4">
      <View className="flex-row items-baseline justify-between gap-3">
        <Text variant="label" weight="semibold" className="text-[16px]">
          Bills
        </Text>
        <Text variant="caption" style={{ color: mutedColor }}>
          {summary.billsMonthPaidLabel ?? "—"} paid ·{" "}
          {summary.billsMonthlyBurnLabel ?? "—"}/mo
        </Text>
      </View>

      {bills.length === 0 ? (
        <Text variant="secondary" style={{ color: mutedColor }}>
          No active bills yet. Add rent, subscriptions, and other recurring
          payments.
        </Text>
      ) : (
        <View style={{ gap: 10 }}>
          {bills.map((b) => (
            <View
              key={b.id}
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  variant="body"
                  weight="medium"
                  style={{ color: foregroundColor }}
                >
                  {b.name}
                </Text>
                <Text variant="caption" style={{ color: mutedColor }}>
                  {b.groupName} · {b.categoryName}
                  {b.nextDateLabel ? ` · due ${b.nextDateLabel}` : " · no due date"}
                </Text>
                {"isActive" in b && b.isActive === false ? (
                  <Text variant="caption" tone="muted">Archived</Text>
                ) : <View className="flex-row gap-4">
                  <Pressable disabled={showAdd || busy || unavailable} onPress={() => {
                    setEditing(b.id);
                    setName(b.name);
                    setAmount(String(b.amount));
                    setCategoryId(b.categoryId);
                    setCadence(b.cadence);
                    setNextDate(b.nextDate?.slice(0, 10) ?? "");
                    setError(null);
                    setShowAdd(true);
                  }}>
                    <Text variant="caption" style={{ color: mutedColor }}>Edit</Text>
                  </Pressable>
                  <Pressable
                  disabled={showAdd || busy || unavailable}
                  onPress={() => void onArchive(b.id)}
                >
                  <Text variant="caption" style={{ color: mutedColor }}>
                    Archive
                  </Text>
                  </Pressable>
                </View>}
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text
                  variant="body"
                  weight="medium"
                  style={{ color: foregroundColor }}
                >
                  {b.monthPaidLabel}
                </Text>
                <Text variant="caption" style={{ color: mutedColor }}>
                  {b.cadence === "one_time" ? `${b.amountLabel} once` : `${b.monthlyExpectedLabel}/mo`}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}

      {error ? (
        <Text variant="secondary" style={{ color: "#b91c1c" }}>
          {error}
        </Text>
      ) : null}

      {showAdd ? (
        <View
          style={{
            gap: 8,
            borderTopWidth: 1,
            borderTopColor: borderColor,
            paddingTop: 12,
          }}
        >
          <TextField
            size="compact"
            value={name}
            onChangeText={setName}
            placeholder="Bill name"
          />
          <TextField
            size="compact"
            value={amount}
            onChangeText={setAmount}
            placeholder="Amount"
            keyboardType="decimal-pad"
          />
          <TextField
            size="compact"
            value={nextDate}
            onChangeText={setNextDate}
            placeholder="Next due YYYY-MM-DD"
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {CADENCES.map((c) => (
              <Pressable
                key={c.value}
                onPress={() => setCadence(c.value)}
              >
                <Text variant="caption" weight="medium">
                  {cadence === c.value ? "✓ " : ""}{c.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {options.map((c) => (
              <Pressable
                key={c.id}
                onPress={() => setCategoryId(c.id)}
              >
                <Text variant="caption" weight="medium">
                  {categoryId === c.id ? "✓ " : ""}{c.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <Pressable
            onPress={() => void onAdd()}
            disabled={busy || unavailable}
            style={{ opacity: busy || unavailable ? 0.45 : 1 }}
          >
            <Text variant="body" weight="semibold">
              {busy ? "Saving…" : "Save bill"}
            </Text>
          </Pressable>
          <Pressable disabled={busy} onPress={closeForm}>
            <Text variant="secondary" style={{ color: mutedColor }}>
              Cancel
            </Text>
          </Pressable>
        </View>
      ) : (
        <Pressable disabled={unavailable} onPress={() => setShowAdd(true)}>
          <Text variant="body" weight="medium">
            Add bill
          </Text>
        </Pressable>
      )}
    </View>
  );
}
