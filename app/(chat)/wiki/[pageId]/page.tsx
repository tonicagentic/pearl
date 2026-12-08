import type { Metadata } from "next";
import { Suspense } from "react";

import { ensureWikiBootstrap, getWikiPage } from "@/lib/db/wiki";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

import { WikiWorkspace } from "../wiki-workspace";

export const metadata: Metadata = {
  title: "Wiki",
};

/**
 * Static shell + Suspense around `params` so Cache Components can prerender
 * the route frame without blocking on runtime page id.
 */
export default function WikiPageRoute({
  params,
}: {
  readonly params: Promise<{ readonly pageId: string }>;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Suspense fallback={<WikiPageFallback />}>
        <ResolvedWikiPage params={params} />
      </Suspense>
    </div>
  );
}

function WikiPageFallback() {
  return (
    <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
      Loading wiki…
    </div>
  );
}

async function ResolvedWikiPage({
  params,
}: {
  readonly params: Promise<{ readonly pageId: string }>;
}) {
  const { pageId } = await params;
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus);

  if (!viewer || setupStatus.storageMode !== "database") {
    return (
      <div className="flex flex-1 items-center justify-center px-4 text-sm text-muted-foreground">
        Sign in with durable storage configured to use the wiki.
      </div>
    );
  }

  const [bootstrap, initialPage] = await Promise.all([
    ensureWikiBootstrap(viewer.id),
    getWikiPage(viewer.id, pageId),
  ]);

  return (
    <WikiWorkspace
      initialPageId={pageId}
      initialPages={bootstrap.pages}
      initialPage={initialPage}
    />
  );
}
