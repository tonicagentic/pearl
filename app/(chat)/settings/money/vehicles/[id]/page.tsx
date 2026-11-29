import type { Metadata } from "next";

import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";
import { VehicleDetailPanel } from "@/components/settings/money/vehicle-detail-panel";

export const metadata: Metadata = { title: "Vehicle" };

export default async function MoneyVehicleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <MoneySettingsFrame
      title="Vehicle"
      description="Ownership, value, and auto insurance."
    >
      <VehicleDetailPanel vehicleId={id} />
    </MoneySettingsFrame>
  );
}
