import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  View,
} from "react-native";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react-native";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { fetchIncomeStatement } from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

function MoneyRow({
  label,
  value,
  mutedColor,
  foregroundColor,
  emphasis,
}: {
  readonly label: string;
  readonly value: string;
  readonly mutedColor?: string;
  readonly foregroundColor?: string;
  readonly emphasis?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 12,
      }}
    >
      <Text
        variant="secondary"
        style={{
          flex: 1,
          color: emphasis ? foregroundColor : mutedColor,
          fontWeight: emphasis ? "500" : undefined,
        }}
      >
        {label}
      </Text>
      <Text
        variant="body"
        weight={emphasis ? "semibold" : "medium"}
        style={{ color: foregroundColor }}
      >
        {value}
      </Text>
    </View>
  );
}

/** Year income statement for the Finances Income tab. */
export function FinancesIncomePanel() {
  const nowYear = new Date().getFullYear();
  const [year, setYear] = useState(nowYear);
  const { offline } = useNetworkStatus();
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;

  const incomeQuery = useQuery({
    queryKey: queryKeys.financesIncome(year),
    queryFn: () => fetchIncomeStatement(year),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  const income = incomeQuery.data;
  const loading = incomeQuery.isPending && income === undefined;
  const showError =
    showQueryErrorBanner(offline, incomeQuery.error) && !income;
  const nextDisabled = year >= nowYear;

  return (
    <View style={{ gap: 20 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous year"
          onPress={() => setYear((y) => y - 1)}
          hitSlop={8}
          style={{
            width: 36,
            height: 36,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 8,
            borderWidth: 1,
            borderColor,
          }}
        >
          <Icon as={ChevronLeftIcon} className="size-4 text-foreground" />
        </Pressable>
        <View style={{ alignItems: "center", gap: 2 }}>
          <Text variant="body" weight="semibold">
            {year}
          </Text>
          <Text variant="caption" style={{ color: mutedColor }}>
            Year to date
            {income ? ` · ${income.period.label}` : null}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next year"
          disabled={nextDisabled}
          onPress={() => {
            if (nextDisabled) return;
            setYear((y) => y + 1);
          }}
          hitSlop={8}
          style={{
            width: 36,
            height: 36,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 8,
            borderWidth: 1,
            borderColor,
            opacity: nextDisabled ? 0.35 : 1,
          }}
        >
          <Icon as={ChevronRightIcon} className="size-4 text-foreground" />
        </Pressable>
      </View>

      {loading ? (
        <View style={{ paddingVertical: 40, alignItems: "center" }}>
          <ActivityIndicator />
        </View>
      ) : showError ? (
        <Pressable onPress={() => void incomeQuery.refetch()}>
          <Text variant="secondary" style={{ color: mutedColor }}>
            {queryErrorMessage(
              incomeQuery.error,
              "Failed to load income.",
            )}
          </Text>
        </Pressable>
      ) : (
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
              Income
            </Text>
            <Text variant="title" weight="semibold">
              {income?.totals.totalIncomeLabel ?? "—"}
            </Text>
          </View>

          {income && income.income.length > 0 ? (
            <View style={{ gap: 8 }}>
              {income.income.map((line) => (
                <MoneyRow
                  key={line.categoryId ?? line.name}
                  label={
                    line.groupName
                      ? `${line.name} · ${line.groupName}`
                      : line.name
                  }
                  value={line.amountLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                />
              ))}
            </View>
          ) : (
            <Text variant="secondary" style={{ color: mutedColor }}>
              No income categorized for this year yet.
            </Text>
          )}

          {income ? (
            <View
              style={{
                gap: 8,
                borderTopWidth: 1,
                borderTopColor: borderColor,
                paddingTop: 12,
              }}
            >
              <MoneyRow
                label="Operating net"
                value={income.totals.operatingNetLabel}
                mutedColor={mutedColor}
                foregroundColor={foregroundColor}
              />
              <MoneyRow
                label="Tax payments"
                value={income.totals.totalTaxesLabel}
                mutedColor={mutedColor}
                foregroundColor={foregroundColor}
              />
              <MoneyRow
                label="Net after tax"
                value={income.totals.netAfterTaxLabel}
                mutedColor={mutedColor}
                foregroundColor={foregroundColor}
                emphasis
              />
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}
