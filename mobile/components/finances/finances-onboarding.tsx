import { useState } from "react";
import { Pressable, View } from "react-native";

import { FinancesAccountsPanel } from "@/components/finances/finances-accounts-screen";
import { FinancesConnectionsPanel } from "@/components/finances/finances-connections-screen";
import {
  GradientGaugeBar,
  SPEND_PALETTE,
  SparklineAccent,
} from "@/components/finances/finances-overview-cards";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";

type OnboardingStep = "intro" | "connect" | "chart";

/**
 * First-run Finances flow: calm 2×2 bento preview cards + full-width Connect CTA,
 * then Plaid link and chart-of-accounts review.
 */
export function FinancesOnboarding({
  onComplete,
  onStart,
  onTaxes,
}: {
  readonly onComplete: () => void;
  readonly onStart: () => void;
  readonly onTaxes: () => void;
}) {
  const [step, setStep] = useState<OnboardingStep>("intro");

  if (step === "intro") {
    return (
      <View className="gap-6 pt-3 pb-4">
        <View className="items-center gap-2.5 px-2">
          <Text
            variant="title"
            weight="semibold"
            className="text-center text-[26px] leading-[32px]"
          >
            Connect your accounts
          </Text>
          <Text
            variant="body"
            tone="muted"
            className="text-center text-[15px] leading-[22px]"
          >
            Link a bank or credit card to see your spending, bills, and balances in Pearl.
          </Text>
        </View>

        <View className="gap-3">
          <Text variant="secondary" tone="muted" weight="medium" className="text-center">
            Preview · Sample data
          </Text>
          <View className="flex-row gap-3">
            <View
              className="border-border/50 bg-card flex-1 justify-between rounded-[24px] border p-4"
              style={{ minHeight: 168 }}
            >
              <View className="gap-0.5">
                <Text variant="secondary" tone="muted" className="text-[14px]">
                  Bills
                </Text>
                <Text
                  variant="title"
                  weight="semibold"
                  className="text-[24px] leading-[30px]"
                >
                  $45.96
                </Text>
              </View>
              <View className="bg-muted/70 mt-3 gap-1.5 rounded-2xl p-2.5">
                <View className="flex-row items-center justify-between gap-1.5">
                  <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                    <View className="size-4 items-center justify-center rounded-full bg-black">
                      <Text
                        variant="caption"
                        weight="semibold"
                        className="text-[9px] text-white"
                      >
                        N
                      </Text>
                    </View>
                    <Text variant="caption" tone="default" numberOfLines={1} className="flex-1 text-[12px]">
                      Streaming
                    </Text>
                  </View>
                  <Text
                    variant="caption"
                    tone="default"
                    weight="medium"
                    className="text-[12px] tabular-nums"
                  >
                    $15.49
                  </Text>
                </View>
                <View className="flex-row items-center justify-between gap-1.5">
                  <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                    <View className="size-4 items-center justify-center rounded-full bg-orange-500">
                      <Text
                        variant="caption"
                        weight="semibold"
                        className="text-[9px] text-white"
                      >
                        F
                      </Text>
                    </View>
                    <Text variant="caption" tone="default" numberOfLines={1} className="flex-1 text-[12px]">
                      Fitness
                    </Text>
                  </View>
                  <Text
                    variant="caption"
                    tone="default"
                    weight="medium"
                    className="text-[12px] tabular-nums"
                  >
                    $12.99
                  </Text>
                </View>
              </View>
            </View>

            <View
              className="border-border/50 bg-card flex-1 justify-between rounded-[24px] border p-4"
              style={{ minHeight: 168 }}
            >
              <View className="gap-0.5">
                <Text variant="secondary" tone="muted" className="text-[14px]">
                  Spending
                </Text>
                <Text
                  variant="title"
                  weight="semibold"
                  className="text-[24px] leading-[30px]"
                >
                  $1,873
                </Text>
              </View>
              <View className="bg-muted/70 mt-3 gap-2 rounded-2xl p-2.5">
                <View className="h-2.5 flex-row overflow-hidden rounded-full">
                  <View
                    style={{ flex: 0.34, backgroundColor: SPEND_PALETTE[0], marginRight: 1.5 }}
                  />
                  <View
                    style={{ flex: 0.24, backgroundColor: SPEND_PALETTE[1], marginRight: 1.5 }}
                  />
                  <View
                    style={{ flex: 0.2, backgroundColor: SPEND_PALETTE[2], marginRight: 1.5 }}
                  />
                  <View
                    style={{ flex: 0.14, backgroundColor: SPEND_PALETTE[3], marginRight: 1.5 }}
                  />
                  <View style={{ flex: 0.08, backgroundColor: SPEND_PALETTE[4] }} />
                </View>
                <View className="gap-1">
                  <View className="flex-row items-center justify-between">
                    <View className="flex-row items-center gap-1.5">
                      <View
                        className="size-1.5 rounded-full"
                        style={{ backgroundColor: SPEND_PALETTE[0] }}
                      />
                      <Text variant="caption" tone="default" className="text-[12px]">
                        Dining
                      </Text>
                    </View>
                    <Text
                      variant="caption"
                      tone="default"
                      weight="medium"
                      className="text-[12px]"
                    >
                      $623
                    </Text>
                  </View>
                  <View className="flex-row items-center justify-between">
                    <View className="flex-row items-center gap-1.5">
                      <View
                        className="size-1.5 rounded-full"
                        style={{ backgroundColor: SPEND_PALETTE[1] }}
                      />
                      <Text variant="caption" tone="default" className="text-[12px]">
                        Groceries
                      </Text>
                    </View>
                    <Text
                      variant="caption"
                      tone="default"
                      weight="medium"
                      className="text-[12px]"
                    >
                      $412
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </View>

          <View className="flex-row gap-3">
            <View
              className="border-border/50 bg-card flex-1 justify-between rounded-[24px] border p-4"
              style={{ minHeight: 156 }}
            >
              <View className="gap-0.5">
                <Text variant="secondary" tone="muted" className="text-[14px]">
                  Net worth
                </Text>
                <Text
                  variant="title"
                  weight="semibold"
                  className="text-[24px] leading-[30px]"
                >
                  $124,000
                </Text>
              </View>
              <View className="bg-muted/70 mt-3 gap-1.5 rounded-2xl p-2.5">
                <SparklineAccent />
                <View className="flex-row items-center justify-between">
                  <Text variant="caption" tone="muted" className="text-[11px]">
                    Jan
                  </Text>
                  <Text variant="caption" tone="muted" className="text-[11px]">
                    Nov
                  </Text>
                </View>
              </View>
            </View>

            <View
              className="border-border/50 bg-card flex-1 justify-between rounded-[24px] border p-4"
              style={{ minHeight: 156 }}
            >
              <View className="gap-0.5">
                <Text variant="secondary" tone="muted" className="text-[14px]">
                  Bills paid
                </Text>
                <Text
                  variant="title"
                  weight="semibold"
                  className="text-[24px] leading-[30px]"
                >
                  85%
                </Text>
              </View>
              <View className="bg-muted/70 mt-3 gap-2 rounded-2xl p-2.5">
                <GradientGaugeBar progress={0.85} />
                <View className="flex-row items-center justify-between">
                  <Text variant="caption" tone="muted" className="text-[11px]">
                    $0
                  </Text>
                  <Text variant="caption" tone="muted" className="text-[11px]">
                    Monthly
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Connect accounts"
          onPress={() => { onStart(); setStep("connect"); }}
          className="bg-foreground mt-1 items-center justify-center rounded-full py-4 active:opacity-80"
        >
          <Text
            variant="label"
            weight="semibold"
            className="text-background text-[16px]"
          >
            Connect accounts
          </Text>
        </Pressable>
        <Button variant="secondary" label="Open taxes without linking" onPress={onTaxes} />
      </View>
    );
  }

  if (step === "chart") {
    return (
      <View style={{ gap: 20 }}>
        <View style={{ gap: 4 }}>
          <Text variant="caption" weight="medium" tone="muted">
            Step 2 of 2
          </Text>
          <Text variant="title" weight="semibold">
            Review your categories
          </Text>
          <Text variant="secondary" tone="muted">
            Rename or add categories to organize new charges.
          </Text>
        </View>
        <FinancesAccountsPanel hideHeader compact />
        <View style={{ gap: 8 }}>
          <Button label="View overview" onPress={onComplete} />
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
        <Text variant="caption" weight="medium" tone="muted">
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
