"use client";

import { useState } from "react";

import { ChartOfAccountsPanel } from "@/components/finances/chart-of-accounts-panel";
import { ConnectionsPanel } from "@/components/finances/connections-panel";
import { Button } from "@/components/ui/button";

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
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Step 2 of 2
          </p>
          <h1 className="text-lg font-semibold">Review your categories</h1>
          <p className="text-sm text-muted-foreground">
            Pearl seeded a chart of accounts so new charges can be categorized.
            Rename or add categories if you want, then continue to Spend.
          </p>
        </header>
        <ChartOfAccountsPanel
          heading="Chart of accounts"
          description="Groups and categories for spend"
          compact
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={onComplete}>
            Continue to Spend
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setStep("connect")}
          >
            Back
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Step 1 of 2
        </p>
        <h1 className="text-lg font-semibold">Connect your accounts</h1>
        <p className="text-sm text-muted-foreground">
          Link a bank or credit card with Plaid. Pearl imports transactions and
          auto-categorizes them against your chart of accounts.
        </p>
      </header>
      <ConnectionsPanel
        hideHeader
        hideXero
        onLinked={() => setStep("chart")}
      />
    </div>
  );
}
