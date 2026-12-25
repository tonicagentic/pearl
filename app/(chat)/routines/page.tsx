import type { Metadata } from "next";
import { Suspense } from "react";

import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

import { RoutinesWorkspace } from "./routines-workspace";

export const metadata: Metadata = {
  title: "Routines",
};

export default function RoutinesPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Suspense
        fallback={
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            Loading routines…
          </div>
        }
      >
        <ResolvedRoutines />
      </Suspense>
    </div>
  );
}

async function ResolvedRoutines() {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus);
  if (!viewer || setupStatus.storageMode !== "database") {
    return (
      <div className="flex flex-1 items-center justify-center px-4 text-sm text-muted-foreground">
        Sign in with durable storage configured to use routines.
      </div>
    );
  }
  return <RoutinesWorkspace />;
}
