import { useCallback } from "react";
import { router, type Href } from "expo-router";

/** Build a canonical finance destination while preserving active scope. */
export function financeHref(href: string, accountId?: string, entityId?: string) {
  const scope = new URLSearchParams();
  if (accountId) scope.set("accountId", accountId);
  if (entityId) scope.set("entityId", entityId);
  const query = scope.toString();
  return `${href}${query ? (href.includes("?") ? "&" : "?") + query : ""}` as Href;
}

export function useFinancePush() {
  return useCallback(
    (href: string, accountId?: string, entityId?: string) =>
      router.push(financeHref(href, accountId, entityId)),
    [],
  );
}
