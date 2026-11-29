import type { Metadata } from "next";

import { ConnectionsPanel } from "@/components/finances/connections-panel";
import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";

export const metadata: Metadata = { title: "Bank feeds" };

export default function MoneyBankFeedsPage() {
  return (
    <MoneySettingsFrame
      title="Bank feeds"
      description="Link banks with Plaid and manage entities for new accounts."
    >
      <ConnectionsPanel />
    </MoneySettingsFrame>
  );
}
