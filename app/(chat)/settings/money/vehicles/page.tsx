import type { Metadata } from "next";

import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";
import { VehiclesPanel } from "@/components/settings/money/vehicles-panel";

export const metadata: Metadata = { title: "Vehicles" };

export default function MoneyVehiclesPage() {
  return (
    <MoneySettingsFrame
      title="Vehicles"
      description="Cars and ownership details."
    >
      <VehiclesPanel />
    </MoneySettingsFrame>
  );
}
