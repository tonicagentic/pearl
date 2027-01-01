import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { Loader2Icon } from "@/components/ui/icons";

import { artifactsPrefix } from "@/agent/lib/artifacts";
import { listLibraryQuotes } from "@/lib/db/library-quotes";
import { listAllGoals } from "@/lib/db/project-goals";
import { listAllNotes } from "@/lib/db/project-notes";
import { listUserProjectArtifactLinks } from "@/lib/db/project-artifacts";
import { listProjects } from "@/lib/db/projects";
import { artifactKindFromBasename } from "@/lib/library/artifact-kind";
import { visibleArtifacts } from "@/lib/library/artifact-catalog";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";
import {
  LibraryBrowser,
  type LibraryGoalOption,
  type LibraryItem,
  type LibraryProjectLink,
  type LibraryProjectOption,
  type LibraryQuoteItem,
} from "./library-browser";
import type { ProjectNoteSummaryDto } from "@/lib/db/project-notes";

export const metadata: Metadata = {
  title: "Library",
};

/**
 * Library: documents, durable files/images, and quotes.
 */
export default function LibraryPage() {
  return (
    <LibraryPageFrame>
      <Suspense fallback={<LibraryFallback />}>
        <ResolvedLibrary />
      </Suspense>
    </LibraryPageFrame>
  );
}

async function ResolvedLibrary() {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus);

  if (!viewer || setupStatus.storageMode !== "database") {
    return (
      <LibraryCard message="Sign in with durable storage configured to see your library." />
    );
  }

  const prefix = artifactsPrefix({
    principalId: viewer.id,
    principalType: "user",
  });

  if (!prefix) {
    return (
      <LibraryCard message="No library scope is available for this account." />
    );
  }

  let items: LibraryItem[] = [];
  let projectLinks: LibraryProjectLink[] = [];
  let artifactsError: string | null = null;

  try {
    const [blobs, links] = await Promise.all([
      visibleArtifacts(viewer.id),
      listUserProjectArtifactLinks(viewer.id),
    ]);
    items = blobs.map((blob) => {
      const basename = blob.pathname.slice(prefix.length);
      return {
        pathname: blob.pathname,
        basename,
        size: blob.size!,
        uploadedAt: blob.uploadedAt,
        kind: artifactKindFromBasename(basename),
      };
    });
    projectLinks = [...links];
  } catch {
    artifactsError =
      "Files and images could not be loaded. Documents and quotes below may still be available.";
  }

  let quotes: LibraryQuoteItem[] = [];
  let quotesError: string | null = null;

  try {
    quotes = [...(await listLibraryQuotes(viewer.id))];
  } catch {
    quotesError =
      "Quotes could not be loaded. Files and documents above may still be available.";
  }

  let notes: ProjectNoteSummaryDto[] = [];
  let notesError: string | null = null;
  try {
    notes = [...(await listAllNotes(viewer.id))];
  } catch {
    notesError = "Documents could not be loaded.";
  }

  let projects: LibraryProjectOption[] = [];
  let goals: LibraryGoalOption[] = [];
  try {
    const [projectRows, goalRows] = await Promise.all([
      listProjects(viewer.id),
      listAllGoals(viewer.id),
    ]);
    projects = projectRows.map((row) => ({ id: row.id, name: row.name }));
    goals = goalRows.map((row) => ({
      id: row.id,
      title: row.title,
      projectId: row.projectId,
    }));
  } catch {
    // Scope chips degrade gracefully without projects/goals.
  }

  return (
    <>
      <header>
        <h1 className="text-lg font-semibold">Library</h1>
        <p className="text-sm text-muted-foreground">
          Documents, files and images Pearl saved to durable storage, quotes from
          chat.
        </p>
      </header>

      <Suspense fallback={<LibraryFallback />}>
        <LibraryBrowser
          initialItems={items}
          initialQuotes={quotes}
          initialNotes={notes}
          projectLinks={projectLinks}
          projects={projects}
          goals={goals}
          artifactsError={artifactsError}
          quotesError={quotesError}
          notesError={notesError}
        />
      </Suspense>
    </>
  );
}

function LibraryFallback() {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
      Loading your library…
    </div>
  );
}

function LibraryCard({ message }: { readonly message: string }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="text-base font-medium">Library</div>
      <p className="mt-1 text-sm text-muted-foreground">{message}</p>
    </div>
  );
}

function LibraryPageFrame({ children }: { readonly children: ReactNode }) {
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
