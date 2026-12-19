import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { DownloadIcon, Loader2Icon } from "@/components/ui/icons";

import { listProfileMemory } from "@/lib/memory/profile-document";
import DiagnosticsSettings from "./diagnostics-settings";
import MemoryImport from "./memory-import";
import MemorySettings from "./memory-settings";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Memory",
};

export default function ProfilePage() {
  return (
    <ProfilePageFrame>
      <Suspense fallback={<ProfileFallback />}>
        <ResolvedProfile />
      </Suspense>
    </ProfilePageFrame>
  );
}

async function ResolvedProfile() {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus);

  if (!viewer || viewer.isAnonymous || setupStatus.authMode === "local-dev") {
    return (
      <ProfileCard
        title="Profile"
        message="Sign in to see what your agent remembers about you."
      />
    );
  }

  const result = await listProfileMemory(setupStatus.authMode, viewer.id).catch(() => null);

  if (!result) {
    return (
      <ProfileCard
        title="Profile"
        message="The memory store could not be reached. Try again later."
      />
    );
  }

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold">Memory</h1>
          <p className="text-sm text-muted-foreground">
            Manage your name, birthday and home in <a className="underline" href="/settings/identity">Personal profile</a>.
            Saved preferences and past conversations are separate.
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

      <MemoryImport />
      <DiagnosticsSettings />
      <MemorySettings entries={result.entries} historyEnabled={result.historyEnabled} version={result.version} />
    </>
  );
}

function ProfileFallback() {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
      Loading your profile…
    </div>
  );
}

/**
 * Same frame contract as the usage page: fill `main`, own scroll, top
 * clearance for the absolutely positioned sidebar/menu controls.
 */
function ProfilePageFrame({ children }: { readonly children: ReactNode }) {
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

function ProfileCard({
  title,
  message,
}: {
  readonly title: string;
  readonly message: string;
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="text-base font-medium">{title}</div>
      <p className="mt-1 text-sm text-muted-foreground">{message}</p>
    </div>
  );
}
