import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useCSSVariable } from "uniwind";

import { Text } from "@/components/ui/text";
import type { MonthSpendSummary } from "@/src/finances-client";
import {
  financesCategoryHref,
  financesGroupHref,
} from "@/src/spend-sankey";

function moneyLabel(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(Math.abs(amount));
}

/** Grouped category rows for Spend — taps open category/group hubs. */
export function SpendCategoryList({
  summary,
}: {
  readonly summary: MonthSpendSummary;
}) {
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedBg = useCSSVariable("--color-muted") as string | undefined;

  const groups = summary.groups
    .filter((g) => g.amount >= 0.0001)
    .slice()
    .sort((a, b) => b.amount - a.amount);

  if (groups.length === 0) {
    return (
      <Text variant="body" tone="muted" className="py-4 text-center">
        No spending this month.
      </Text>
    );
  }

  return (
    <View style={{ gap: 16 }}>
      <Text
        variant="secondary"
        weight="medium"
        className="uppercase tracking-wide"
      >
        Categories
      </Text>
      {groups.map((group) => {
        const cats = summary.categories
          .filter((c) => {
            if (c.amount < 0.0001) return false;
            if (group.groupId) return c.groupId === group.groupId;
            return c.groupName === group.name && c.groupId == null;
          })
          .sort((a, b) => b.amount - a.amount);

        return (
          <View key={group.groupId ?? `name:${group.name}`} style={{ gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={group.name}
              onPress={() =>
                router.push(
                  financesGroupHref({
                    year: summary.year,
                    month: summary.month,
                    groupId: group.groupId,
                    groupName: group.groupId ? undefined : group.name,
                  }) as never,
                )
              }
              style={{
                flexDirection: "row",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: 12,
                paddingHorizontal: 4,
              }}
            >
              <Text variant="label" weight="medium">
                {group.name}
              </Text>
              <Text variant="caption" tone="muted">
                {moneyLabel(group.amount)}
              </Text>
            </Pressable>
            <View
              style={{
                overflow: "hidden",
                borderRadius: 16,
                backgroundColor: mutedBg,
              }}
            >
              {cats.map((cat, index) => (
                <View key={cat.categoryId ?? `uncat:${cat.name}`}>
                  {index > 0 ? (
                    <View
                      style={{
                        marginHorizontal: 16,
                        height: 1,
                        backgroundColor: borderColor,
                      }}
                    />
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={cat.name}
                    onPress={() =>
                      router.push(
                        financesCategoryHref({
                          categoryId: cat.categoryId,
                          year: summary.year,
                          month: summary.month,
                        }) as never,
                      )
                    }
                    style={{
                      minHeight: 48,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      paddingHorizontal: 16,
                      paddingVertical: 12,
                    }}
                  >
                    <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
                      {cat.name}
                    </Text>
                    <Text variant="label" weight="medium">
                      {moneyLabel(cat.amount)}
                    </Text>
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}
