import type { Metadata } from "next";
import { Suspense } from "react";

import { getUserProfile } from "@/lib/db/profile";
import { toProfileDto } from "@/lib/profile/serialize";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

import { ShopSettings } from "./shop-client";

export const metadata: Metadata = { title: "Sizing profile" };

export default function ShopPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
          <header>
            <h1 className="text-lg font-semibold">Sizing profile</h1>
            <p className="text-sm text-muted-foreground">
              Save your clothing and shoe sizes so shopping results can suggest
              better-fit options.
            </p>
          </header>
          <Suspense
            fallback={
              <p className="text-sm text-muted-foreground">
                Loading sizing profile…
              </p>
            }
          >
            <AuthenticatedShop />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

async function AuthenticatedShop() {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup);

  if (!viewer) {
    return (
      <p className="rounded-lg border bg-card p-4 text-sm">
        Sign in to edit your sizing profile.
      </p>
    );
  }

  if (setup.storageMode !== "database") {
    return (
      <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        Sizing profile needs database persistence.
      </p>
    );
  }

  const profile = toProfileDto(await getUserProfile(viewer.id));
  return <ShopSettings initialProfile={profile} />;
}
