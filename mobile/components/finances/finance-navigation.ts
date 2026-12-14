import { useCallback } from "react";
import { router, usePathname, type Href } from "expo-router";

/** Keep drill-downs on the originating stack so Back restores its filters and scroll. */
export function financeHref(pathname: string, href: string, accountId?: string) {
  const prefix = pathname === "/more/finances" || pathname.startsWith("/more/finances/")
    ? "/more"
    : "";
  const account = accountId
    ? `${href.includes("?") ? "&" : "?"}accountId=${encodeURIComponent(accountId)}`
    : "";
  return `${prefix}${href}${account}` as Href;
}

export function useFinancePush() {
  const pathname = usePathname();
  return useCallback(
    (href: string, accountId?: string) => router.push(financeHref(pathname, href, accountId)),
    [pathname],
  );
}
