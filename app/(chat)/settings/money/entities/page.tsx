import type { Metadata } from "next";

import { EntitiesPanel } from "@/components/settings/money/entities-panel";
import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";

export const metadata: Metadata = { title: "Entities" };

export default function MoneyEntitiesPage() {
  return (
    <MoneySettingsFrame
      title="Entities"
      description="Owner-operated businesses and pass-through LLCs that own accounts and activity."
    >
      <EntitiesPanel />
    </MoneySettingsFrame>
  );
}
