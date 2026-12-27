import { View } from "react-native";

import { FinancesConnectionsPanel } from "@/components/finances/finances-connections-screen";
import { CalendarDaysIcon, LandmarkIcon, TrendingUpIcon } from "@/components/ui/icons";
import { Text } from "@/components/ui/text";
import { FinanceButton as Button, FinanceCard, FinanceIcon, FinanceRow } from "./finance-ui";

const FEATURES = [
  { icon: TrendingUpIcon, title: "See where money goes", subtitle: "Spending grouped by category each month" },
  { icon: CalendarDaysIcon, title: "Stay ahead of bills", subtitle: "Track recurring payments and what’s due next" },
  { icon: LandmarkIcon, title: "All your accounts", subtitle: "Balances from your banks and cards in one place" },
];

/** First-run Finances flow: intro, then Plaid link. */
export function FinancesOnboarding({ connecting, onConnectingChange, onComplete }: {
  readonly connecting: boolean;
  readonly onConnectingChange: (connecting: boolean) => void;
  readonly onComplete: () => void;
}) {
  if (connecting) {
    return (
      <View className="gap-5">
        <View className="gap-1">
          <Text variant="title">Connect your accounts</Text>
          <Text variant="secondary">
            Link a bank or card with Plaid. Pearl imports your transactions and sorts them into categories.
          </Text>
        </View>
        <FinancesConnectionsPanel hideHeader onLinked={onComplete} />
        <Button label="Back" variant="ghost" onPress={() => onConnectingChange(false)} />
      </View>
    );
  }

  return (
    <View className="gap-6 pb-4 pt-4">
      <View className="items-center gap-2 px-2">
        <Text variant="display" className="text-center">Connect your accounts</Text>
        <Text variant="detail" tone="muted" className="text-center">
          Link a bank or credit card to see your spending, bills, and balances.
        </Text>
      </View>
      <FinanceCard flush>
        {FEATURES.map((feature, i) => (
          <FinanceRow key={feature.title} divider={i > 0} title={feature.title} subtitle={feature.subtitle}
            leading={<FinanceIcon icon={feature.icon} />} />
        ))}
      </FinanceCard>
      <Button label="Connect accounts" onPress={() => onConnectingChange(true)} />
    </View>
  );
}
