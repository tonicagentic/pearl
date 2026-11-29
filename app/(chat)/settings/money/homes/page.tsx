import type { Metadata } from "next";

import { HomesPanel } from "@/components/settings/money/homes-panel";
import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";

export const metadata: Metadata = { title: "Homes" };

export default function MoneyHomesPage() {
  return (
    <MoneySettingsFrame
      title="Homes"
      description="Addresses, occupancy, and recurring home costs."
    >
      <HomesPanel />
    </MoneySettingsFrame>
  );
}
