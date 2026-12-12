import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Bank Connection — Pearl",
};

/**
 * Universal Link return target for Plaid OAuth institutions (Chase, Bank of
 * America, Wells Fargo, Capital One, etc.) on iOS and web.
 *
 * On iOS with AASA active, iOS hands this URL directly back to the native
 * Plaid Link SDK. If opened in a browser tab, prompt the user to return to Pearl.
 */
export default function PlaidOAuthReturnPage() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-xl font-semibold tracking-tight">
        Returning to Pearl
      </h1>
      <p className="text-sm text-muted-foreground">
        Bank authorization finished. If Pearl did not reopen automatically, tap
        below or return to the app to finish connecting your account.
      </p>
      <a
        href="pearl://settings/money/bank-feeds"
        className="inline-flex h-10 items-center justify-center rounded-full bg-foreground px-5 text-sm font-medium text-background"
      >
        Open Pearl
      </a>
    </main>
  );
}
