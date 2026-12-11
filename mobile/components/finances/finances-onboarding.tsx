import { useState } from "react";
import { View } from "react-native";
import {
  BarChart3Icon,
  LandmarkIcon,
  TagsIcon,
} from "lucide-react-native";

import { FinancesAccountsPanel } from "@/components/finances/finances-accounts-screen";
import { FinancesConnectionsPanel } from "@/components/finances/finances-connections-screen";
import { Button } from "@/components/ui/button";
import { FinancesIllustration } from "@/components/ui/hub-empty-illustrations";
import { HubEmptyState } from "@/components/ui/hub-empty-state";
import { Text } from "@/components/ui/text";

type OnboardingStep = "intro" | "connect" | "chart";

/**
 * First-run Finances flow: explain how Finances works, connect a bank via Plaid,
 * review the chart of accounts, then hand off to the Spend hub.
 */
export function FinancesOnboarding({
  onComplete,
}: {
  readonly onComplete: () => void;
}) {
  const [step, setStep] = useState<OnboardingStep>("intro");

  if (step === "intro") {
    return (
      <HubEmptyState
        graphic={<FinancesIllustration />}
        title="Understand your money"
        description="Connect your accounts to track spending, bills, and cash flow automatically."
        points={[
          {
            icon: LandmarkIcon,
            text: "Link checking, savings, and credit cards securely through Plaid.",
          },
          {
            icon: TagsIcon,
            text: "Transactions are auto-categorized against your personal chart of accounts.",
          },
          {
            icon: BarChart3Icon,
            text: "See monthly spend breakdowns, recurring bills, and trends at a glance.",
          },
        ]}
        action={{
          label: "Connect accounts",
          onPress: () => setStep("connect"),
        }}
        className="px-2 py-4"
      />
    );
  }

  if (step === "chart") {
    return (
      <View style={{ gap: 20 }}>
        <View style={{ gap: 4 }}>
          <Text
            variant="caption"
            weight="medium"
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
      <Button
        label="Back"
        variant="secondary"
        size="inline"
        onPress={() => setStep("intro")}
      />
    </View>
  );
}
