import type { Metadata } from "next";
import { Suspense } from "react";

import { LibraryFileEditorPage } from "./file-editor-page";

export const metadata: Metadata = {
  title: "File",
};

export default function LibraryFilePage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
          <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
            <LibraryFileEditorPage />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
