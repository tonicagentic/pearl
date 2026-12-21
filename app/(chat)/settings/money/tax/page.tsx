import type { Metadata } from "next";

import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";
import { TaxProfilePanel } from "@/components/settings/money/tax-profile-panel";

export const metadata: Metadata = { title: "Tax profile" };

export default function MoneyTaxPage() {
  return (
    <div className="ph-no-capture contents" data-ph-mask="">
    <MoneySettingsFrame
      title="Tax profile"
      description="Filing status, residency, and filer identity. SSN is write-only."
    >
      <TaxProfilePanel />
    </MoneySettingsFrame>
    </div>
  );
}
