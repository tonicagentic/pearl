import type { Metadata } from "next";
import { Suspense } from "react";
import { ConnectionReturnClient } from "./return-client";

export const metadata: Metadata = { title: "Connection authorization" };

/** The provider never sends tokens here. Connect owns its OAuth callback and
 * stores the grant for the signed-in account before returning to this page. */
export default function ConnectionReturnPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4 py-16">
          <div className="w-full max-w-md rounded-xl border bg-card p-6">
            <h1 className="text-lg font-semibold">Return to Pearl</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Finishing authorization and routing you back to your conversation.
            </p>
          </div>
        </div>
      }
    >
      <ConnectionReturnClient />
    </Suspense>
  );
}
