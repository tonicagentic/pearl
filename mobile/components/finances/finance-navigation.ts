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

export const FINANCES_UNCATEGORIZED_ID = "uncategorized";

export function financesCategoryHref(opts: {
  categoryId: string | null | undefined;
  year: number;
  month: number;
}) {
  const id =
    opts.categoryId && opts.categoryId.trim()
      ? opts.categoryId.trim()
      : FINANCES_UNCATEGORIZED_ID;
  const p = new URLSearchParams();
  p.set("year", String(opts.year));
  p.set("month", String(opts.month));
  return `/finances/categories/${encodeURIComponent(id)}?${p.toString()}`;
}

export function financesGroupHref(opts: {
  year: number;
  month: number;
  groupId?: string | null;
  groupName?: string | null;
}) {
  const p = new URLSearchParams();
  p.set("year", String(opts.year));
  p.set("month", String(opts.month));
  if (opts.groupId) p.set("groupId", opts.groupId);
  if (opts.groupName) p.set("groupName", opts.groupName);
  return `/finances/group?${p.toString()}`;
}
