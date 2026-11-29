import type { Metadata } from "next";
import { Suspense } from "react";

import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";
import { VehicleDetailPanel } from "@/components/settings/money/vehicle-detail-panel";

export const metadata: Metadata = { title: "Vehicle" };

export default function MoneyVehicleDetailPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  return (
    <MoneySettingsFrame
      title="Vehicle"
      description="Ownership, value, and auto insurance."
    >
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading vehicle…</p>
        }
      >
        <ResolvedVehicleDetail params={params} />
      </Suspense>
    </MoneySettingsFrame>
  );
}

async function ResolvedVehicleDetail({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <VehicleDetailPanel vehicleId={id} />;
}
