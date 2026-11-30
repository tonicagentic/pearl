/** Keep this many recently opened SessionStores warm for instant re-open. */
export const RETAINED_STORE_LIMIT = 10;
/** Silent presence / list backstop while any row is working/waiting/unread. */
export const PRESENCE_POLL_MS = 1_500;
/** Slow backstop when every Recents row is idle (push + foreground cover the rest). */
export const IDLE_POLL_MS = 30_000;