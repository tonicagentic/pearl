import { createHash } from "node:crypto";
import type { ChatListPage } from "@/lib/chat/types";

export type SidebarRevision = {
  readonly seq: string;
  readonly chatChanged: boolean;
  readonly automationChatIds: readonly string[];
};

type SidebarSnapshot = {
  readonly page: ChatListPage;
  readonly revision: string | null;
  readonly digest: string;
};

type Entry = {
  readonly snapshot: SidebarSnapshot;
  readonly refreshAt: number;
};

type RevisionInput = {
  readonly seq: string;
  readonly chatIds: readonly string[];
};

/** Private process-local state. Pass only an already authenticated account ID. */
export function createSidebarReader({
  readRevision,
  readPage,
  now = Date.now,
  maxAccounts = 128,
  maxPageBytes = 64 * 1024,
  recheckMs = 120_000,
  fallbackMs = 1_000,
}: {
  readRevision: (userId: string, previous?: RevisionInput) => Promise<SidebarRevision | null>;
  readPage: (userId: string, now: number) => Promise<{ page: ChatListPage; refreshAt: number }>;
  now?: () => number;
  maxAccounts?: number;
  maxPageBytes?: number;
  recheckMs?: number;
  fallbackMs?: number;
}) {
  const cached = new Map<string, Entry>();
  const inFlight = new Map<string, Promise<SidebarSnapshot>>();

  function remember(userId: string, entry: Entry) {
    cached.delete(userId);
    if (cached.size >= maxAccounts) cached.delete(cached.keys().next().value!);
    cached.set(userId, entry);
    return entry.snapshot;
  }

  function save(userId: string, page: ChatListPage, revision: string | null, refreshAt: number) {
    const body = JSON.stringify(page);
    const snapshot = { page, revision, digest: createHash("sha256").update(body).digest("hex") };
    if (maxAccounts > 0 && Buffer.byteLength(body) <= maxPageBytes) {
      remember(userId, { snapshot, refreshAt });
    } else {
      cached.delete(userId);
    }
    return snapshot;
  }

  async function load(userId: string): Promise<SidebarSnapshot> {
    const entry = cached.get(userId);
    const previous = entry?.snapshot;
    const seq = previous?.revision;
    // Read the revision BEFORE any page miss. A concurrent commit can cause
    // a redundant reload, but a page is never cached against an unseen write.
    const revision = await readRevision(userId, previous && previous.revision !== null ? {
      seq: previous.revision,
      chatIds: previous.page.items.map((row) => row.id),
    } : undefined).catch(() => null);
    const at = now();

    if (entry && previous && at < entry.refreshAt) {
      if (!revision && seq === null) return remember(userId, entry);
      if (revision && seq != null && !revision.chatChanged) {
        const automationIds = new Set(revision.automationChatIds);
        let changed = false;
        const items = previous.page.items.map((row) => {
          const isAutomation = automationIds.has(row.id);
          if (isAutomation === row.isAutomation) return row;
          changed = true;
          return { ...row, isAutomation };
        });
        if (changed) {
          return save(userId, { ...previous.page, items }, revision.seq, entry.refreshAt);
        }
        return remember(userId, {
          ...entry,
          snapshot: seq === revision.seq ? previous : { ...previous, revision: revision.seq },
        });
      }
    }

    const { page, refreshAt } = await readPage(userId, at);
    return save(userId, page, revision?.seq ?? null,
      Math.min(refreshAt, at + (revision ? recheckMs : fallbackMs)));
  }

  return function read(userId: string): Promise<SidebarSnapshot> {
    const active = inFlight.get(userId);
    if (active) return active;

    const pending = load(userId);
    // At capacity, keep serving new accounts without retaining their promises.
    if (inFlight.size < maxAccounts) {
      inFlight.set(userId, pending);
      const release = () => { inFlight.delete(userId); };
      void pending.then(release, release);
    }
    return pending;
  };
}
