"use client";

import { useSearchParams } from "next/navigation";
import Link from "next/link";

import { LibraryFileEditor } from "../library-file-editor";

export function LibraryFileEditorPage() {
  const searchParams = useSearchParams();
  const pathname = searchParams.get("pathname");

  if (!pathname) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">Missing file path.</p>
        <Link href="/library" className="text-sm underline">
          Back to Library
        </Link>
      </div>
    );
  }

  return <LibraryFileEditor pathname={pathname} />;
}
