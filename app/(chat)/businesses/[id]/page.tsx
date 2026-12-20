import { notFound } from "next/navigation";

import { BusinessWorkspace } from "@/components/businesses/business-workspace";
import { loadBusinessHub } from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const instant = false;

export default async function BusinessDetailPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup);
  if (!viewer || setup.storageMode !== "database") notFound();

  const { id } = await params;
  const hub = await withUserDb(viewer.id, async () => loadBusinessHub(id));
  if (!hub) notFound();
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4">
      <BusinessWorkspace initial={hub} />
    </div>
  );
}
