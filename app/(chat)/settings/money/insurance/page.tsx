import type { Metadata } from "next";
import { Suspense } from "react";

import { InsurancePanel } from "@/components/settings/money/insurance-panel";
import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";

export const metadata: Metadata = { title: "Insurance" };

export default function MoneyInsurancePage() {
  return (
    <MoneySettingsFrame
      title="Insurance"
      description="Health plans, plus links to auto and home insurance."
    >
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading insurance…</p>
        }
      >
        <InsurancePanel />
      </Suspense>
    </MoneySettingsFrame>
  );
}
