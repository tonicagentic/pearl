import type { Metadata } from "next";
import { Suspense } from "react";

import { ensureWikiBootstrap, getWikiPage } from "@/lib/db/wiki";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

import { WikiWorkspace } from "./wiki-workspace";

export const metadata: Metadata = {
  title: "Wiki",
};

/**
 * Personal wiki: nested documentation pages with encrypted storage and
 * per-save history. Tree + open page load on the server; editor is lazy.
 */
export default function WikiPage() {
  return (
    <div className="ph-no-capture flex min-h-0 flex-1 flex-col" data-ph-mask="">
      <Suspense fallback={<WikiFallback />}>
        <ResolvedWiki />
      </Suspense>
    </div>
  );
}

function WikiFallback() {
  return (
    <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
      Loading wiki…
    </div>
  );
}

async function ResolvedWiki() {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus);

  if (!viewer || setupStatus.storageMode !== "database") {
    return (
      <div className="flex flex-1 items-center justify-center px-4 text-sm text-muted-foreground">
        Sign in with durable storage configured to use the wiki.
      </div>
    );
  }

  const bootstrap = await ensureWikiBootstrap(viewer.id);
  const initialPage = await getWikiPage(viewer.id, bootstrap.openPageId);

  return (
    <WikiWorkspace
      initialPageId={bootstrap.openPageId}
      initialPages={bootstrap.pages}
      initialPage={initialPage}
    />
  );
}
