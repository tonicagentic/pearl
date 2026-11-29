import { Pressable, ScrollView, View } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type FinancesTab =
  | "spend"
  | "transactions"
  | "reconcile"
  | "classify"
  | "connections"
  | "accounts"
  | "tasks";

export const FINANCES_TABS: readonly {
  readonly key: FinancesTab;
  readonly label: string;
}[] = [
  { key: "spend", label: "Spend" },
  { key: "transactions", label: "Transactions" },
  { key: "reconcile", label: "Reconcile" },
  { key: "classify", label: "Classify" },
  { key: "connections", label: "Connections" },
  { key: "accounts", label: "Accounts" },
  { key: "tasks", label: "Tasks" },
] as const;

/** In-view Finances tabs — same pill pattern as project / goal / chat empty. */
export function FinancesSubnav({
  tab,
  onTabChange,
}: {
  readonly tab: FinancesTab;
  readonly onTabChange: (tab: FinancesTab) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="mb-3"
      contentContainerClassName="flex-row items-center gap-1.5"
    >
      {FINANCES_TABS.map(({ key, label }) => {
        const selected = tab === key;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onTabChange(key)}
            className={cn(
              "shrink-0 rounded-full px-3 py-1.5",
              selected
                ? "border border-border/50 bg-muted"
                : "border border-transparent",
            )}
          >
            <Text
              className={cn(
                "text-sm font-medium",
                selected ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
      <View className="w-1" />
    </ScrollView>
  );
}
