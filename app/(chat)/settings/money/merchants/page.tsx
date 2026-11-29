import type { Metadata } from "next";

import { ClassifyPanel } from "@/components/finances/classify-panel";
import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";

export const metadata: Metadata = { title: "Merchants" };

export default function MoneyMerchantsPage() {
  return (
    <MoneySettingsFrame
      title="Merchants"
      description="Known payees, match keys, and default categories."
    >
      <ClassifyPanel initialSegment="merchants" />
    </MoneySettingsFrame>
  );
}
