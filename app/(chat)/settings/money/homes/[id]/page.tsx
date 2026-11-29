import type { Metadata } from "next";
import { Suspense } from "react";

import { HomeDetailPanel } from "@/components/settings/money/home-detail-panel";
import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";

export const metadata: Metadata = { title: "Home" };

export default function MoneyHomeDetailPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  return (
    <MoneySettingsFrame title="Home" description="Edit home details and lines.">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading home…</p>
        }
      >
        <ResolvedHomeDetail params={params} />
      </Suspense>
    </MoneySettingsFrame>
  );
}

async function ResolvedHomeDetail({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <HomeDetailPanel homeId={id} />;
}
