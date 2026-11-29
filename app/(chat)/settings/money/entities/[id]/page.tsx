import type { Metadata } from "next";

import { EntityDetailPanel } from "@/components/settings/money/entity-detail-panel";
import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";

export const metadata: Metadata = { title: "Entity" };

export default async function MoneyEntityDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <MoneySettingsFrame
      title="Entity"
      description="Name, tax class, and ownership for this business."
    >
      <EntityDetailPanel entityId={id} />
    </MoneySettingsFrame>
  );
}
