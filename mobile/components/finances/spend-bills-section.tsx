import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { Text } from "@/components/ui/text";
import {
  createFinanceBill,
  type MonthSpendSummary,
} from "@/src/finances-client";

const CADENCES = [
  { value: "monthly", label: "Monthly" },
  { value: "weekly", label: "Weekly" },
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
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const bills = summary.bills ?? [];
  const options = summary.billCategoryOptions ?? [];
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [cadence, setCadence] = useState("monthly");
  const [categoryId, setCategoryId] = useState(options[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const onAdd = async () => {
    const trimmed = name.trim();
    const amt = Number(amount);
    const cat = categoryId || options[0]?.id;
    if (!trimmed || !cat || !Number.isFinite(amt)) return;
    setBusy(true);
    setError(null);
    try {
      await createFinanceBill({
        name: trimmed,
        categoryId: cat,
        amount: amt,
        cadence,
      });
      setName("");
      setAmount("");
      setShowAdd(false);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add bill.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View
      style={{
        borderWidth: 1,
        borderColor,
        borderRadius: 12,
        padding: 14,
        gap: 12,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <Text variant="secondary" tone="muted">
          Bills
        </Text>
        <Text variant="caption" style={{ color: mutedColor }}>
          {summary.billsMonthPaidLabel ?? "$0"} paid ·{" "}
          {summary.billsMonthlyBurnLabel ?? "$0"}/mo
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
                  {b.nextDateLabel ? ` · due ${b.nextDateLabel}` : ""}
                </Text>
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
                  of {b.monthlyExpectedLabel}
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
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Bill name"
            placeholderTextColor={mutedColor}
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
              color: foregroundColor,
              backgroundColor,
            }}
          />
          <TextInput
            value={amount}
            onChangeText={setAmount}
            placeholder="Amount"
            keyboardType="decimal-pad"
            placeholderTextColor={mutedColor}
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
              color: foregroundColor,
              backgroundColor,
            }}
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {CADENCES.map((c) => (
              <Pressable
                key={c.value}
                onPress={() => setCadence(c.value)}
                style={{
                  borderWidth: 1,
                  borderColor,
                  borderRadius: 999,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  opacity: cadence === c.value ? 1 : 0.55,
                }}
              >
                <Text variant="caption" weight="medium">
                  {c.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {options.map((c) => (
              <Pressable
                key={c.id}
                onPress={() => setCategoryId(c.id)}
                style={{
                  borderWidth: 1,
                  borderColor,
                  borderRadius: 999,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  opacity: (categoryId || options[0]?.id) === c.id ? 1 : 0.55,
                }}
              >
                <Text variant="caption" weight="medium">
                  {c.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <Pressable
            onPress={() => void onAdd()}
            disabled={
              busy ||
              !name.trim() ||
              !(categoryId || options[0]?.id) ||
              !Number.isFinite(Number(amount))
            }
            style={{
              opacity:
                busy ||
                !name.trim() ||
                !(categoryId || options[0]?.id) ||
                !Number.isFinite(Number(amount))
                  ? 0.45
                  : 1,
            }}
          >
            <Text variant="body" weight="semibold">
              {busy ? "Adding…" : "Save bill"}
            </Text>
          </Pressable>
          <Pressable onPress={() => setShowAdd(false)}>
            <Text variant="secondary" style={{ color: mutedColor }}>
              Cancel
            </Text>
          </Pressable>
        </View>
      ) : (
        <Pressable onPress={() => setShowAdd(true)}>
          <Text variant="body" weight="medium">
            Add bill
          </Text>
        </Pressable>
      )}
    </View>
  );
}
