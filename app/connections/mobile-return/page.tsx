import type { Metadata } from "next";
import { Suspense } from "react";

import { MobileReturnClient } from "./mobile-return-client";

export const metadata: Metadata = {
  title: "Returning to Pearl",
};

/**
 * Standalone mobile OAuth return page (outside `(chat)` so unauthenticated
 * mobile Safari never renders the web app shell or sign-in gate).
 *
 * Registered in `apple-app-site-association` for direct iOS Universal Link
 * handoff, with an immediate `pearl:///` redirect and button fallback.
 */
export default function MobileConnectionReturnPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
          <h1 className="text-xl font-semibold tracking-tight">
            Returning to Pearl
          </h1>
          <a
            href="pearl:///settings/plugins"
            className="inline-flex h-10 items-center justify-center rounded-full bg-foreground px-5 text-sm font-medium text-background"
          >
            Open Pearl
          </a>
        </main>
      }
    >
      <MobileReturnClient />
    </Suspense>
  );
}
