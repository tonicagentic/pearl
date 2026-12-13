const SAFE_CONNECTION_ID = /^[a-z0-9-]+$/;

/**
 * Rewrite incoming Universal Links and custom-scheme OAuth returns so
 * Expo Router lands on the right screen (or keeps the current screen when
 * returning from an in-progress OAuth browser session).
 */
export function redirectSystemPath({
  path,
  initial,
}: {
  readonly path: string;
  readonly initial: boolean;
}): string | null {
  try {
    const parsed = new URL(path, "pearl://");
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";

    if (pathname === "/connections/mobile-return") {
      // Returning from OAuth while already in the app: keep the user on the
      // exact screen that started Connect while `useOAuthReturnRefresh` reloads.
      if (!initial) return null;
      const id = parsed.searchParams.get("id")?.trim() ?? "";
      if (id && SAFE_CONNECTION_ID.test(id)) {
        return `/settings/plugins/${encodeURIComponent(id)}`;
      }
      return "/settings/plugins";
    }

    if (pathname === "/plaid-oauth" || pathname.startsWith("/plaid-oauth/")) {
      return initial ? "/settings/money/bank-feeds" : null;
    }

    return path;
  } catch {
    return path;
  }
}
