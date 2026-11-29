import type { Metadata } from "next";

import { HomeDetailPanel } from "@/components/settings/money/home-detail-panel";
import { MoneySettingsFrame } from "@/components/settings/money/money-settings-frame";

export const metadata: Metadata = { title: "Home" };

export default async function MoneyHomeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <MoneySettingsFrame title="Home" description="Edit home details and lines.">
      <HomeDetailPanel homeId={id} />
    </MoneySettingsFrame>
  );
}
