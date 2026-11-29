import type { Metadata } from "next";

import { InsurancePanel } from "@/components/settings/money/insurance-panel";
import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";

export const metadata: Metadata = { title: "Insurance" };

export default function MoneyInsurancePage() {
  return (
    <MoneySettingsFrame
      title="Insurance"
      description="Health plans, plus links to auto and home insurance."
    >
      <InsurancePanel />
    </MoneySettingsFrame>
  );
}
