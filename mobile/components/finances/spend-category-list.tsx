import { Pressable, StyleSheet, View } from "react-native";
import { useFinancePush } from "@/components/finances/finance-navigation";
import { ChevronRightIcon } from "@/components/ui/icons";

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
  accountId,
}: {
  readonly summary: MonthSpendSummary;
  readonly accountId?: string;
}) {
  const openFinance = useFinancePush();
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
              accessibilityLabel={`${group.name}, ${moneyLabel(group.amount)}`}
              onPress={() =>
                openFinance(
                  financesGroupHref({
                    year: summary.year,
                    month: summary.month,
                    groupId: group.groupId,
                    groupName: group.groupId ? undefined : group.name,
                  }), accountId,
                )
              }
              className="min-h-11 flex-row items-center justify-between gap-3 pl-4 pr-9 active:opacity-70"
            >
              <Text variant="secondary" weight="semibold" tone="muted" className="flex-1" numberOfLines={1}>
                {group.name}
              </Text>
              <Text variant="secondary" tone="muted" weight="medium" className="tabular-nums">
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
                    accessibilityLabel={`${cat.name}, ${moneyLabel(cat.amount)}`}
                    onPress={() =>
                      openFinance(
                        financesCategoryHref({
                          categoryId: cat.categoryId,
                          year: summary.year,
                          month: summary.month,
                        }), accountId,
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
                      <Text variant="body" weight="medium" className="text-[15px] tabular-nums">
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
