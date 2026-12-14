import { useCallback } from "react";
import { router, usePathname, type Href } from "expo-router";

/** Keep drill-downs on the originating stack so Back restores its filters and scroll. */
export function financeHref(pathname: string, href: string, accountId?: string, entityId?: string) {
  const prefix = pathname === "/more/finances" || pathname.startsWith("/more/finances/")
    ? "/more"
    : "";
  const scope = new URLSearchParams();
  if (accountId) scope.set("accountId", accountId);
  if (entityId) scope.set("entityId", entityId);
  const query = scope.toString();
  return `${prefix}${href}${query ? (href.includes("?") ? "&" : "?") + query : ""}` as Href;
}

export function useFinancePush() {
  const pathname = usePathname();
  return useCallback(
    (href: string, accountId?: string, entityId?: string) =>
      router.push(financeHref(pathname, href, accountId, entityId)),
    [pathname],
  );
}
