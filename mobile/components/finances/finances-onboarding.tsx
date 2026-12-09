import { useState } from "react";
import { View } from "react-native";

import { FinancesAccountsPanel } from "@/components/finances/finances-accounts-screen";
import { FinancesConnectionsPanel } from "@/components/finances/finances-connections-screen";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";

type OnboardingStep = "connect" | "chart";

/**
 * First-run Finances flow: connect a bank via Plaid, review the chart of
 * accounts, then hand off to the Spend hub.
 */
export function FinancesOnboarding({
  onComplete,
}: {
  readonly onComplete: () => void;
}) {
  const [step, setStep] = useState<OnboardingStep>("connect");

  if (step === "chart") {
    return (
      <View style={{ gap: 20 }}>
        <View style={{ gap: 4 }}>
          <Text
            variant="caption"
            weight="medium"
            className="uppercase tracking-wide"
            tone="muted"
          >
            Step 2 of 2
          </Text>
          <Text variant="title" weight="semibold">
            Review your categories
          </Text>
          <Text variant="secondary" tone="muted">
            Pearl seeded a chart of accounts so new charges can be categorized.
            Rename or add categories if you want, then continue to Spend.
          </Text>
        </View>
        <FinancesAccountsPanel hideHeader compact />
        <View style={{ gap: 8 }}>
          <Button label="Continue to Spend" onPress={onComplete} />
          <Button
            label="Back"
            variant="secondary"
            size="inline"
            onPress={() => setStep("connect")}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 4 }}>
        <Text
          variant="caption"
          weight="medium"
          className="uppercase tracking-wide"
          tone="muted"
        >
          Step 1 of 2
        </Text>
        <Text variant="title" weight="semibold">
          Connect your accounts
        </Text>
        <Text variant="secondary" tone="muted">
          Link a bank or credit card with Plaid. Pearl imports transactions and
          auto-categorizes them against your chart of accounts.
        </Text>
      </View>
      <FinancesConnectionsPanel
        hideHeader
        onLinked={() => setStep("chart")}
      />
    </View>
  );
}
