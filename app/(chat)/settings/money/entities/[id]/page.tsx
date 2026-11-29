import type { Metadata } from "next";
import { Suspense } from "react";

import { EntityDetailPanel } from "@/components/settings/money/entity-detail-panel";
import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";

export const metadata: Metadata = { title: "Entity" };

export default function MoneyEntityDetailPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  return (
    <MoneySettingsFrame
      title="Entity"
      description="Name, tax class, and ownership for this business."
    >
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading entity…</p>
        }
      >
        <ResolvedEntityDetail params={params} />
      </Suspense>
    </MoneySettingsFrame>
  );
}

async function ResolvedEntityDetail({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <EntityDetailPanel entityId={id} />;
}
