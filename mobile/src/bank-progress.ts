import type { BankFeed } from "./finances-client";

export function bankProgress(feed: BankFeed) {
  switch (feed.status) {
    case "login_required":
    case "reconnect":
      return "Reconnect required";
    case "error":
    case "retry":
      return "Update failed";
    case "awaiting_bank":
      return "Waiting for bank";
    case "importing":
    case "syncing":
      return "Importing";
    case "linked":
      return "Linked";
    case "active":
      if (feed.lastRefreshedAt && (!feed.lastSuccessfulUpdate ||
          Date.parse(feed.lastRefreshedAt) > Date.parse(feed.lastSuccessfulUpdate))) {
        return "Waiting for bank";
      }
      return feed.lastSyncedAt ? "Connected" : "Linked";
    default:
      return "Check connection";
  }
}

export function isBankPending(feed: BankFeed) {
  const progress = bankProgress(feed);
  return progress === "Importing" || progress === "Linked" || progress === "Waiting for bank";
}

export function bankTimestamp(iso: string | null) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "Unknown";
  return new Date(iso).toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}

export function bankSummary(feeds: BankFeed[]) {
  if (feeds.some(feed => bankProgress(feed) === "Reconnect required")) return "Reconnect needed";
  if (feeds.some(feed => bankProgress(feed) === "Update failed")) return "Update failed";
  const pending = feeds.find(isBankPending);
  if (pending) return bankProgress(pending);
  if (feeds.some(feed => bankProgress(feed) !== "Connected")) return "Check connection";
  if (feeds.some(feed => !feed.lastSuccessfulUpdate)) return "Bank check unknown";
  const oldest = Math.min(...feeds.map(feed => Date.parse(feed.lastSuccessfulUpdate!)));
  return Number.isFinite(oldest) ? `Checked ${bankTimestamp(new Date(oldest).toISOString())}` : "Bank check unknown";
}
