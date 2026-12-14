/** Pure Finances href / period URL helpers — safe for client components. */

export type ReportSearchParams = {
  period?: string;
  year?: string;
  month?: string;
  quarter?: string;
  from?: string;
  to?: string;
  entityId?: string;
};

export function transactionsHref(opts: {
  from: Date;
  to: Date;
  entityId?: string;
  categoryId?: string | null;
  type?: string;
}) {
  const p = new URLSearchParams();
  p.set("from", opts.from.toISOString().slice(0, 10));
  p.set("to", opts.to.toISOString().slice(0, 10));
  if (opts.entityId) p.set("entityId", opts.entityId);
  if (opts.categoryId) p.set("categoryId", opts.categoryId);
  if (opts.type) p.set("type", opts.type);
  return `/transactions?${p.toString()}`;
}

/** Pearl Finances drilldown (stays in the main app, not Pearl Money). */
export function financesTransactionsHref(opts: {
  from: Date;
  to: Date;
  year?: number;
  month?: number;
  categoryId?: string | null;
  groupId?: string | null;
  groupName?: string | null;
  accountId?: string | null;
  entityId?: string;
  spendOnly?: boolean;
  /** Defaults to web `/finances/transactions`; mobile passes the same path. */
  basePath?: string;
}) {
  const p = new URLSearchParams();
  p.set("from", opts.from.toISOString().slice(0, 10));
  p.set("to", opts.to.toISOString().slice(0, 10));
  if (opts.year) p.set("year", String(opts.year));
  if (opts.month) p.set("month", String(opts.month));
  if (opts.categoryId) p.set("categoryId", opts.categoryId);
  if (opts.groupId) p.set("groupId", opts.groupId);
  if (opts.groupName) p.set("groupName", opts.groupName);
  if (opts.accountId) p.set("accountId", opts.accountId);
  if (opts.entityId) p.set("entityId", opts.entityId);
  if (opts.spendOnly) p.set("spendOnly", "1");
  const base = opts.basePath ?? "/finances/transactions";
  return `${base}?${p.toString()}`;
}

/** Sentinel path segment for null-category spend on category hub routes. */
export const FINANCES_UNCATEGORIZED_ID = "uncategorized";

/** Category hub (month total + share + transactions). */
export function financesCategoryHref(opts: {
  categoryId: string | null | undefined;
  year: number;
  month: number;
  accountId?: string;
  entityId?: string;
  /** Defaults to `/finances/categories`. */
  basePath?: string;
}) {
  const id =
    opts.categoryId && opts.categoryId.trim()
      ? opts.categoryId.trim()
      : FINANCES_UNCATEGORIZED_ID;
  const p = new URLSearchParams();
  p.set("year", String(opts.year));
  p.set("month", String(opts.month));
  if (opts.accountId) p.set("accountId", opts.accountId);
  if (opts.entityId) p.set("entityId", opts.entityId);
  const base = opts.basePath ?? "/finances/categories";
  return `${base}/${encodeURIComponent(id)}?${p.toString()}`;
}

/** Group index: categories in a spend group for the month. */
export function financesGroupHref(opts: {
  year: number;
  month: number;
  accountId?: string;
  entityId?: string;
  groupId?: string | null;
  groupName?: string | null;
  /** Defaults to `/finances/group`. */
  basePath?: string;
}) {
  const p = new URLSearchParams();
  p.set("year", String(opts.year));
  p.set("month", String(opts.month));
  if (opts.groupId) p.set("groupId", opts.groupId);
  if (opts.groupName) p.set("groupName", opts.groupName);
  if (opts.accountId) p.set("accountId", opts.accountId);
  if (opts.entityId) p.set("entityId", opts.entityId);
  const base = opts.basePath ?? "/finances/group";
  return `${base}?${p.toString()}`;
}
