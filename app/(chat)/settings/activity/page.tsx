import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { DownloadIcon, Loader2Icon } from "@/components/ui/icons";

import { ActivityLogClient } from "@/components/settings/activity-log-client";
import { listUserActivity } from "@/lib/activity/log";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Activity & Audit Log",
};

export default function SettingsActivityPage() {
  return (
    <ActivityPageFrame>
      <Suspense fallback={<ActivityFallback />}>
        <ResolvedActivity />
      </Suspense>
    </ActivityPageFrame>
  );
}

async function ResolvedActivity() {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus);

  if (!viewer || setupStatus.storageMode !== "database") {
    return (
      <div className="rounded-lg border bg-card p-4">
        <h1 className="text-base font-semibold">Activity & Audit Log</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {setupStatus.storageMode === "database"
            ? "Sign in to review Pearl's actions, approvals, and file changes."
            : "Activity logging requires durable database storage."}
        </p>
      </div>
    );
  }

  const items = await listUserActivity(viewer.id, { limit: 80 });

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold">Activity & Audit Log</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            A transparent timeline of approvals, outbound tool actions,
            automations, file revisions, wiki edits, and notifications on your
            account.
          </p>
        </div>
        <a
          href="/api/account/export"
          download
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
        >
          <DownloadIcon className="size-3.5" />
          Export all data (.zip)
        </a>
      </header>

      <ActivityLogClient initialItems={items} />
    </>
  );
}

function ActivityFallback() {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
      Loading activity…
    </div>
  );
}

function ActivityPageFrame({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          {children}
        </div>
      </div>
    </div>
  );
}
