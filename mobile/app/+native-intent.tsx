import { tabOwnedHref } from "@/src/tab-owned-href";

const SAFE_CONNECTION_ID = /^[a-z0-9-]+$/;
function safeReturnPath(value: string | null): string | null {
  const candidate = value?.trim() ?? "";
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//")) {
    return null;
  }
  if (/[\\\r\n]/.test(candidate)) return null;
  try {
    const parsed = new URL(candidate, "https://pearl.local");
    if (parsed.origin !== "https://pearl.local") return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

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
    const schemePath =
      parsed.protocol === "pearl:" && parsed.hostname
        ? `/${parsed.hostname}${parsed.pathname}`
        : parsed.pathname;
    const pathname = schemePath.replace(/\/+$/, "") || "/";

    if (pathname === "/verify-email") {
      const token = parsed.searchParams.get("token")?.trim() ?? "";
      return token
        ? `/verify-email?token=${encodeURIComponent(token)}`
        : "/verify-email";
    }

    if (pathname === "/connections/mobile-return") {
      // Returning from OAuth while already in the app: keep the user on the
      // exact screen that started Connect while `useOAuthReturnRefresh` reloads.
      if (!initial) return null;
      const returnPath = safeReturnPath(parsed.searchParams.get("returnPath"));
      if (returnPath) return tabOwnedHref(returnPath);
      const id = parsed.searchParams.get("id")?.trim() ?? "";
      if (id && SAFE_CONNECTION_ID.test(id)) {
        return `/settings/plugins/${encodeURIComponent(id)}`;
      }
      return "/settings/plugins";
    }

    if (pathname === "/plaid-oauth" || pathname.startsWith("/plaid-oauth/")) {
      return initial ? "/settings/money/bank-feeds" : null;
    }

    const canonicalPath = `${schemePath || "/"}${parsed.search}${parsed.hash}`;
    const qualifiedPath = tabOwnedHref(canonicalPath);
    return qualifiedPath === canonicalPath ? path : qualifiedPath;
  } catch {
    return path;
  }
}
