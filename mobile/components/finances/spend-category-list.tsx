import { useState } from "react";
import { Pressable, View } from "react-native";

import { financesCategoryHref, financesGroupHref, useFinancePush } from "@/components/finances/finance-navigation";
import { Icon } from "@/components/ui/icon";
import { ChevronDownIcon, ChevronUpIcon } from "@/components/ui/icons";
import { Text } from "@/components/ui/text";
import type { MonthSpendSummary } from "@/src/finances-client";
import { FinanceCard, FinanceDivider, FinanceEmpty, FinanceRow, money, tabular } from "./finance-ui";
import { SPEND_PALETTE } from "./finances-overview-cards";

export function spendShare(amount: number, total: number) {
  if (amount < 0) return "Net refund";
  if (total <= 0) return null;
  return `${Math.round((amount / total) * 100)}%`;
}

/** One spending breakdown: groups expand to show their categories. */
export function SpendCategoryList({ summary, accountId, entityId }: {
  readonly summary: MonthSpendSummary;
  readonly accountId?: string;
  readonly entityId?: string;
}) {
  const openFinance = useFinancePush();
  const [expanded, setExpanded] = useState<string | null>(null);
  const groups = summary.groups.slice().sort((a, b) => b.amount - a.amount);
  const period = { year: summary.year, month: summary.month };
  const color = (i: number) => SPEND_PALETTE[Math.min(i, SPEND_PALETTE.length - 1)];

  if (groups.length === 0) {
    return <FinanceCard flush><FinanceEmpty title="No spending this month" /></FinanceCard>;
  }

  return (
    <FinanceCard flush>
      {groups[0].amount > 0 ? (
        <View className="mx-4 mb-1 mt-4 h-2 flex-row gap-0.5 overflow-hidden rounded-full">
          {groups.map((g, i) => g.amount > 0 ? (
            <View key={g.groupId ?? g.name} style={{ flex: g.amount, minWidth: 3, backgroundColor: color(i) }} />
          ) : null)}
        </View>
      ) : null}
      {groups.map((group, i) => {
        const key = group.groupId ?? `name:${group.name}`;
        const open = expanded === key;
        const cats = summary.categories
          .filter((c) => group.groupId ? c.groupId === group.groupId : c.groupName === group.name && c.groupId == null)
          .sort((a, b) => b.amount - a.amount);
        return (
          <View key={key}>
            {i > 0 ? <FinanceDivider /> : null}
            <Pressable accessibilityRole="button" accessibilityLabel={`${group.name}, ${money(group.amount)}`}
              accessibilityState={{ expanded: open }} onPress={() => setExpanded(open ? null : key)}
              className="min-h-[52px] flex-row items-center gap-3 px-4 py-3 active:bg-muted/60">
              <View className="size-2.5 rounded-full" style={{ backgroundColor: color(i) }} />
              <Text variant="detail" weight="medium" className="min-w-0 flex-1" numberOfLines={1}>{group.name}</Text>
              <Text variant="caption" style={tabular}>{spendShare(group.amount, summary.totalSpent)}</Text>
              <Text variant="detail" weight="medium" style={tabular}>{money(group.amount)}</Text>
              <Icon as={open ? ChevronUpIcon : ChevronDownIcon} size={16} className="text-muted-foreground" />
            </Pressable>
            {open ? (
              <View className="bg-muted/40 pl-5">
                {cats.map((cat, j) => (
                  <FinanceRow key={cat.categoryId ?? `uncat:${cat.name}`} divider={j > 0} title={cat.name}
                    value={money(cat.amount)} accessibilityLabel={`${cat.name}, ${money(cat.amount)}`}
                    onPress={() => openFinance(financesCategoryHref({ ...period, categoryId: cat.categoryId }), accountId, entityId)} />
                ))}
                <FinanceRow divider={cats.length > 0} title={`View all ${group.name}`}
                  onPress={() => openFinance(financesGroupHref({ ...period, groupId: group.groupId,
                    groupName: group.groupId ? undefined : group.name }), accountId, entityId)} />
              </View>
            ) : null}
          </View>
        );
      })}
    </FinanceCard>
  );
}
