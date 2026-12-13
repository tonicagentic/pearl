import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { ChevronRightIcon } from "lucide-react-native";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import type { MonthSpendSummary } from "@/src/finances-client";
import { financesCategoryHref, financesGroupHref } from "@/src/spend-sankey";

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
    <View className="gap-4">
      {groups.map((group) => {
        const cats = summary.categories
          .filter((c) => {
            if (c.amount < 0.0001) return false;
            if (group.groupId) return c.groupId === group.groupId;
            return c.groupName === group.name && c.groupId == null;
          })
          .sort((a, b) => b.amount - a.amount);

        return (
          <View key={group.groupId ?? `name:${group.name}`} className="gap-2">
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
              className="flex-row items-baseline justify-between gap-3 px-1 active:opacity-70"
            >
              <Text variant="secondary" weight="semibold" tone="muted">
                {group.name}
              </Text>
              <Text variant="caption" tone="muted" weight="medium">
                {moneyLabel(group.amount)}
              </Text>
            </Pressable>
            <View className="border-border/50 bg-card overflow-hidden rounded-[20px] border">
              {cats.map((cat, index) => (
                <View key={cat.categoryId ?? `uncat:${cat.name}`}>
                  {index > 0 ? (
                    <View
                      className="bg-border/60 mx-4"
                      style={{ height: StyleSheet.hairlineWidth }}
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
                    className="min-h-12 flex-row items-center justify-between gap-3 px-4 py-3 active:bg-muted/50"
                  >
                    <Text
                      variant="body"
                      weight="medium"
                      numberOfLines={1}
                      className="flex-1 text-[15px]"
                    >
                      {cat.name}
                    </Text>
                    <View className="flex-row items-center gap-1">
                      <Text variant="body" weight="semibold" className="text-[15px]">
                        {moneyLabel(cat.amount)}
                      </Text>
                      <Icon
                        as={ChevronRightIcon}
                        className="text-muted-foreground/60 size-4"
                      />
                    </View>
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
