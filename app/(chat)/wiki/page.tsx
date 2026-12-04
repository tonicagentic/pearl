import type { Metadata } from "next";

import { WikiWorkspace } from "./wiki-workspace";

export const metadata: Metadata = {
  title: "Wiki",
};

/**
 * Personal wiki: nested documentation pages with encrypted storage and
 * per-save history. Client workspace bootstraps via /api/wiki.
 */
export default function WikiPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <WikiWorkspace />
    </div>
  );
}
