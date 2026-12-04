import type { Metadata } from "next";
import { Suspense } from "react";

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
  return <WikiWorkspace initialPageId={pageId} />;
}
