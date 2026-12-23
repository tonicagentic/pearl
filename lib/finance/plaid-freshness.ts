/** Soft Transactions Refresh throttle — ask the bank about every 6 hours. */
export const PLAID_REFRESH_MAX_AGE_MS = 6 * 60 * 60 * 1000;

/** Treat institution data older than this as stale in UI copy. */
export const PLAID_SYNC_STALE_MS = 24 * 60 * 60 * 1000;

/** Client debounce for open-Finances sync-all. */
export const PLAID_OPEN_SYNC_DEBOUNCE_MS = 5 * 60 * 1000;

/** Server claim timeout; clients can check for abandoned imports after this interval. */
export const PLAID_IMPORT_LEASE_SECONDS = 5 * 60;

export type PlaidFeedFreshnessInput = {
  status: string;
  lastSyncedAt: Date | string | null;
  lastRefreshedAt?: Date | string | null;
  /** Plaid institution check time (`last_successful_update`). */
  lastSuccessfulUpdate?: Date | string | null;
  /** Metadata only. Not a bank check or an import. */
  updatedAt?: Date | string | null;
};

export type PlaidFeedsFreshness = {
  asOf: string | null;
  lastRefreshedAt: string | null;
  staleItemCount: number;
  needsReconnectCount: number;
  itemCount: number;
};

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Never turn metadata or polling activity into an institution check. */
export function resolveItemAsOf(item: PlaidFeedFreshnessInput): Date | null {
  return toDate(item.lastSuccessfulUpdate);
}

export function resolveItemSyncedAt(item: PlaidFeedFreshnessInput): Date | null {
  return toDate(item.lastSyncedAt);
}

/** Manual checks also let the server reclaim an abandoned import lease. */
export function plaidRecoveryAction(item: PlaidFeedFreshnessInput) {
  switch (item.status) {
    case "login_required":
    case "reconnect":
      return "Reconnect";
    case "error":
    case "retry":
      return "Retry sync";
    case "syncing":
    case "importing":
    case "awaiting_bank":
    case "linked":
      return "Check status";
    default: {
      const requested = toDate(item.lastRefreshedAt);
      const checked = resolveItemAsOf(item);
      return requested && (!checked || requested > checked) ? "Check status" : "Sync";
    }
  }
}

/** A successful token exchange may still have a failed import. */
export function plaidLinkIssue(result: {
  itemId: string;
  feeds: { id: string; status: string }[];
  sync?: { ok?: boolean; error?: string; syncError?: string };
  syncError?: string;
}) {
  const feed = result.feeds.find(f => f.id === result.itemId);
  if (!feed) return "Bank connection not found. Reload connections.";
  if (feed.status === "login_required" || feed.status === "reconnect") {
    return result.sync?.error || "Reconnect this bank to resume imports.";
  }
  if (result.syncError || result.sync?.syncError || result.sync?.ok === false ||
      feed.status === "error" || feed.status === "retry") {
    return result.sync?.error || "Bank linked, but the import failed. Retry sync below.";
  }
  return null;
}

export function buildPlaidFeedsFreshness(
  items: PlaidFeedFreshnessInput[],
): PlaidFeedsFreshness {
  items = items.filter((item) => item.status !== "archived");
  if (items.length === 0) {
    return {
      asOf: null,
      lastRefreshedAt: null,
      staleItemCount: 0,
      needsReconnectCount: 0,
      itemCount: 0,
    };
  }

  const now = Date.now();
  let oldestAsOf: Date | null = null;
  let newestRefresh: Date | null = null;
  let staleItemCount = 0;
  let needsReconnectCount = 0;
  let unknownCheck = false;

  for (const item of items) {
    if (item.status === "login_required") {
      needsReconnectCount += 1;
    }
    const asOf = resolveItemAsOf(item);
    if (!asOf) unknownCheck = true;
    if (asOf && (!oldestAsOf || asOf < oldestAsOf)) oldestAsOf = asOf;
    if (item.status !== "active" || !asOf || now - asOf.getTime() > PLAID_SYNC_STALE_MS) {
      staleItemCount += 1;
    }
    const refreshed = toDate(item.lastRefreshedAt);
    if (refreshed && (!newestRefresh || refreshed > newestRefresh)) {
      newestRefresh = refreshed;
    }
  }

  return {
    asOf: unknownCheck ? null : oldestAsOf?.toISOString() ?? null,
    lastRefreshedAt: newestRefresh?.toISOString() ?? null,
    staleItemCount,
    needsReconnectCount,
    itemCount: items.length,
  };
}

/** Relative label for the Finances hub (no "realtime" claims). */
export function formatPlaidFreshnessLabel(
  freshness: PlaidFeedsFreshness,
  opts?: { updating?: boolean; formatDistance: (date: Date) => string },
): string | null {
  if (freshness.itemCount === 0) return null;
  if (opts?.updating) return "Updating bank feeds…";

  const asOf = freshness.asOf ? new Date(freshness.asOf) : null;
  let base: string;
  if (!asOf) {
    base = "Bank check time unavailable";
  } else if (freshness.staleItemCount > 0) {
    base = `Bank data may be stale (as of ${opts?.formatDistance(asOf) ?? asOf.toISOString()})`;
  } else {
    const ageMs = Date.now() - asOf.getTime();
    if (ageMs < 60 * 60 * 1000) {
      base = `Bank data updated ${opts?.formatDistance(asOf) ?? "recently"}`;
    } else {
      base = `Bank data as of ${opts?.formatDistance(asOf) ?? asOf.toISOString()}`;
    }
  }

  if (freshness.needsReconnectCount > 0) {
    const n = freshness.needsReconnectCount;
    base += ` · ${n} bank${n === 1 ? "" : "s"} need reconnect`;
  }
  return base;
}

/** Per-feed relative label: "checked 3 hours ago". */
export function formatFeedCheckedLabel(
  item: PlaidFeedFreshnessInput,
  formatDistance: (date: Date) => string,
): string | null {
  const asOf = resolveItemAsOf(item);
  if (!asOf) return null;
  return `checked ${formatDistance(asOf)}`;
}

export function shouldRefreshPlaidItem(input: {
  status: string;
  lastSuccessfulUpdate?: Date | string | null;
  lastRefreshedAt: Date | string | null;
  forceRefresh?: boolean;
  now?: Date;
}): boolean {
  if (!["active", "error", "awaiting_bank"].includes(input.status)) return false;
  const now = input.now ?? new Date();
  const bank = toDate(input.lastSuccessfulUpdate)?.getTime() ?? 0;
  const request = toDate(input.lastRefreshedAt)?.getTime() ?? 0;
  // Don't keep moving the goalposts during an outstanding async extraction.
  if (request > bank && now.getTime() - request < PLAID_REFRESH_MAX_AGE_MS) return false;
  if (input.forceRefresh) return true;
  return now.getTime() - bank >= PLAID_REFRESH_MAX_AGE_MS;
}

export function plaidErrorCode(err: unknown): string {
  if (typeof err !== "object" || err === null) return "";
  const e = err as {
    body?: { error_code?: string };
    error_code?: string;
    response?: { data?: { error_code?: string } };
  };
  const code = e.body?.error_code ?? e.error_code ?? e.response?.data?.error_code;
  return typeof code === "string" ? code.toUpperCase() : "";
}
