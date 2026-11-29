import type { Metadata } from "next";
import { Suspense } from "react";

import { LibraryNoteEditor } from "../../library-note-editor";

export const metadata: Metadata = {
  title: "Note",
};

export default async function LibraryNotePage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
  const { id } = await params;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
            <LibraryNoteEditor noteId={id} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
