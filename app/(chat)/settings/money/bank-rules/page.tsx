import type { Metadata } from "next";

import { ClassifyPanel } from "@/components/finances/classify-panel";
import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";

export const metadata: Metadata = { title: "Bank rules" };

export default function MoneyBankRulesPage() {
  return (
    <MoneySettingsFrame
      title="Bank rules"
      description="Auto-categorize inbox transactions. Contacts live here too."
    >
      <ClassifyPanel initialSegment="rules" />
    </MoneySettingsFrame>
  );
}
