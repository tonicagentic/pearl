import type { Metadata } from "next";

import { ChartOfAccountsPanel } from "@/components/finances/chart-of-accounts-panel";
import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";

export const metadata: Metadata = { title: "Chart of accounts" };

export default function MoneyChartOfAccountsPage() {
  return (
    <MoneySettingsFrame
      title="Chart of accounts"
      description="Groups and categories for spending and income."
    >
      <ChartOfAccountsPanel />
    </MoneySettingsFrame>
  );
}
