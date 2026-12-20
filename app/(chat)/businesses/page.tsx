import type { Metadata } from "next";
import { Suspense } from "react";

import { BusinessesHub } from "@/components/businesses/businesses-hub";
import { listBusinessHubs } from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Businesses",
};

export default function BusinessesPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
          <header>
            <h1 className="text-lg font-semibold">Businesses</h1>
            <p className="text-sm text-muted-foreground">
              Group hubs for legal entities, setup checklists, compliance deadlines, and shared operations.
            </p>
          </header>
          <Suspense fallback={<p className="text-sm text-muted-foreground">Loading businesses…</p>}>
            <ResolvedBusinesses />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

async function ResolvedBusinesses() {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup);
  if (!viewer || setup.storageMode !== "database") {
    return (
      <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        Sign in with durable storage configured to manage business hubs.
      </p>
    );
  }
  const hubs = await withUserDb(viewer.id, async () => listBusinessHubs());
  return <BusinessesHub initialHubs={hubs} />;
}
