import type { Metadata } from "next";

import { MoneyIndex } from "@/components/settings/money/money-index";

export const metadata: Metadata = { title: "Money" };

export default function MoneySettingsPage() {
  return <MoneyIndex />;
}
