import { useEffect, useState, type ReactNode } from "react";
import {
  QueryClient,
  QueryClientProvider as TanStackQueryClientProvider,
  focusManager,
} from "@tanstack/react-query";
import { AppState, type AppStateStatus, Platform } from "react-native";

import {
  DOMAIN_LIST_STALE_MS,
  readDomainSnapshot,
  readDomainValueSnapshot,
  writeDomainValueSnapshot,
  type DomainSnapshotKind,
} from "./domain-snapshot-cache";
import type { GoalDto } from "./goals-client";
import { isTransportFailure } from "./http";
import type { ProjectDto } from "./projects-client";

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Library / notes / quotes set 60s per-query; keep a modest default
        // for hubs that still want relatively fresh lists.
        staleTime: 30_000,
        retry: 1,
        refetchOnWindowFocus: true,
      },
    },
  });
}

function onAppStateChange(status: AppStateStatus) {
  if (Platform.OS !== "web") {
    focusManager.setFocused(status === "active");
  }
}

const PERSISTED_SNAPSHOT_ENTRIES: ReadonlyArray<{
  readonly kind: DomainSnapshotKind;
  readonly queryKey: readonly unknown[];
}> = [
  { kind: "projects", queryKey: ["projects"] },
  { kind: "goals", queryKey: ["goals"] },
  { kind: "tasks", queryKey: ["tasks"] },
  { kind: "notes", queryKey: ["notes"] },
  { kind: "library", queryKey: ["library"] },
  { kind: "automations", queryKey: ["automations"] },
  { kind: "wiki", queryKey: ["wiki"] },
  // Do not persist `financesAccounts` to disk so bank balances/accounts never sit in plaintext cache.
  { kind: "feed", queryKey: ["feed"] },
];

export async function hydrateDomainQueries(
  client: QueryClient,
  accountKey: string,
  options?: {
    readonly isCancelled?: () => boolean;
    readonly readSnapshot?: typeof readDomainSnapshot;
    readonly readValueSnapshot?: typeof readDomainValueSnapshot;
    readonly hydratingKeys?: Set<string>;
  },
): Promise<void> {
  if (!accountKey || accountKey === "signed-out") return;
  const isCancelled = options?.isCancelled ?? (() => false);

  const entries = options?.readSnapshot
    ? PERSISTED_SNAPSHOT_ENTRIES.slice(0, 2)
    : PERSISTED_SNAPSHOT_ENTRIES;

  const snapshots = await Promise.all(
    entries.map(async (entry) => {
      if (options?.readSnapshot) {
        const snap = await options.readSnapshot<unknown>(
          accountKey,
          entry.kind,
        );
        return {
          entry,
          data: snap?.items,
          fetchedAt: snap?.fetchedAt,
        };
      }
      const reader = options?.readValueSnapshot ?? readDomainValueSnapshot;
      const snap = await reader<unknown>(accountKey, entry.kind);
      return {
        entry,
        data: snap?.data,
        fetchedAt: snap?.fetchedAt,
      };
    }),
  );

  if (isCancelled()) return;

  const seedIfEmpty = (
    key: readonly unknown[],
    data: unknown,
    fetchedAt?: string,
  ) => {
    if (isCancelled() || data === undefined) return;
    const state = client.getQueryState(key);
    if (state && (state.dataUpdatedAt > 0 || state.data !== undefined)) {
      return;
    }
    const parsedTime = fetchedAt ? Date.parse(fetchedAt) : Number.NaN;
    const updatedAt = Number.isFinite(parsedTime) ? parsedTime : 1;
    const hash = JSON.stringify(key);
    options?.hydratingKeys?.add(hash);
    try {
      client.setQueryData(key, data, { updatedAt });
    } finally {
      options?.hydratingKeys?.delete(hash);
    }
  };

  for (const { entry, data, fetchedAt } of snapshots) {
    if (data !== undefined) {
      seedIfEmpty(entry.queryKey, data, fetchedAt);
    }
  }
}

const KEY_TO_SNAPSHOT_KIND = new Map<string, DomainSnapshotKind>(
  PERSISTED_SNAPSHOT_ENTRIES.map((entry) => [
    JSON.stringify(entry.queryKey),
    entry.kind,
  ]),
);

function attachDomainSnapshotPersistence(
  client: QueryClient,
  accountKey: string,
  hydratingKeys: ReadonlySet<string>,
): () => void {
  if (!accountKey || accountKey === "signed-out") return () => {};

  const timers = new Map<DomainSnapshotKind, ReturnType<typeof setTimeout>>();

  const scheduleWrite = (kind: DomainSnapshotKind, data: unknown) => {
    const existing = timers.get(kind);
    if (existing) clearTimeout(existing);
    timers.set(
      kind,
      setTimeout(() => {
        timers.delete(kind);
        void writeDomainValueSnapshot(accountKey, kind, data);
      }, 450),
    );
  };

  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated") return;
    const query = event.query;
    if (query.state.status !== "success") return;
    const data = query.state.data;
    if (data === undefined || data === null) return;
    const hash = JSON.stringify(query.queryKey);
    if (hydratingKeys.has(hash)) return;
    const kind = KEY_TO_SNAPSHOT_KIND.get(hash);
    if (kind) {
      scheduleWrite(kind, data);
    }
  });

  return () => {
    unsubscribe();
    for (const timer of timers.values()) {
      clearTimeout(timer);
    }
    timers.clear();
  };
}

/**
 * Per-account QueryClient. Remount via `accountKey` on sign-out / switch so
 * cached records from another user cannot leak.
 */
export function QueryProvider({
  accountKey,
  children,
}: {
  readonly accountKey: string;
  readonly children: ReactNode;
}) {
  const [client] = useState(() => createQueryClient());

  useEffect(() => {
    const subscription = AppState.addEventListener("change", onAppStateChange);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    // Drop in-memory rows from the prior account; disk is already per-accountKey.
    client.clear();
    if (accountKey === "signed-out") {
      return;
    }
    let cancelled = false;
    const hydratingKeys = new Set<string>();
    const unsubscribe = attachDomainSnapshotPersistence(
      client,
      accountKey,
      hydratingKeys,
    );
    void hydrateDomainQueries(client, accountKey, {
      isCancelled: () => cancelled,
      hydratingKeys,
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [accountKey, client]);

  return (
    <TanStackQueryClientProvider client={client} key={accountKey}>
      {children}
    </TanStackQueryClientProvider>
  );
}

/** Red load/retry banners — not when offline or transport failures. */
export function showQueryErrorBanner(
  offline: boolean,
  error: unknown,
): boolean {
  if (error == null) return false;
  if (offline || isTransportFailure(error)) return false;
  return true;
}

export function queryErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export const queryKeys = {
  automations: ["automations"] as const,
  goals: ["goals"] as const,
  goal: (id: string) => ["goals", id] as const,
  notes: ["notes"] as const,
  note: (id: string) => ["notes", id] as const,
  tasks: ["tasks"] as const,
  task: (id: string) => ["tasks", id] as const,
  library: ["library"] as const,
  quotes: ["quotes"] as const,
  quotesForChat: (chatId: string) => ["quotes", "chat", chatId] as const,
  projects: ["projects"] as const,
  project: (id: string) => ["projects", id] as const,
  updates: ["updates"] as const,
  profile: ["profile"] as const,
  connections: ["connections"] as const,
  appleSyncStatus: ["apple-sync-status"] as const,
  connectionGrants: ["connection-grants"] as const,
  credentialConnections: ["credential-connections"] as const,
  connectedAgents: ["connected-agents"] as const,
  skills: ["skills"] as const,
  pluginCatalog: (kind: string) => ["plugin-catalog", kind] as const,
  financesMonth: (year: number, month: number, accountId?: string, entityId?: string) =>
    ["finances", year, month, accountId ?? "all", ...(entityId ? [entityId] : [])] as const,
  financesAccounts: ["finances-accounts"] as const,
  financesTransactions: (params: string) =>
    ["finances-transactions", params] as const,
  financesIncome: (year: number, accountId?: string, entityId?: string) =>
    ["finances-income", year, ...(accountId || entityId ? [{ accountId, entityId }] : [])] as const,
  financesIncomeMonth: (year: number, month: number | null, accountId?: string, entityId?: string) =>
    ["finances", "income-month", year, month, ...(accountId || entityId ? [{ accountId, entityId }] : [])] as const,
  financesPlanSummary: (year: number, month: number) =>
    ["finances-plan-summary", year, month] as const,
  financesTaxSummary: (year: number) =>
    ["finances-tax-summary", year] as const,
  financesCategories: ["finances-categories"] as const,
  financesMerchants: ["finances-merchants"] as const,
  financesContacts: ["finances-contacts"] as const,
  financesBankRules: ["finances-bank-rules"] as const,
  financesEntities: ["finances-entities"] as const,
  financesEntity: (id: string) => ["finances-entities", id] as const,
  financesHomes: ["finances-homes"] as const,
  financesHome: (id: string) => ["finances-homes", id] as const,
  financesVehicles: ["finances-vehicles"] as const,
  financesVehicle: (id: string) => ["finances-vehicles", id] as const,
  financesTaxProfile: ["finances-tax-profile"] as const,
  financesHealth: ["finances-health"] as const,
  financesUncleared: (accountId: string) =>
    ["finances-uncleared", accountId] as const,
  financesBills: ["finances-bills"] as const,
  wiki: ["wiki"] as const,
  wikiTrash: ["wiki", "trash"] as const,
  wikiPage: (id: string) => ["wiki", "page", id] as const,
  customAgents: ["custom-agents"] as const,
  agentTemplates: ["agent-templates"] as const,
  memories: ["memories"] as const,
  capabilities: ["capabilities"] as const,
  mailboxes: ["mailboxes"] as const,
  usageSummary: ["usage-summary"] as const,
  billingStatus: ["billing-status"] as const,
  wikiRevisions: (id: string) => ["wiki", "revisions", id] as const,
  activity: (category: string) => ["activity", category] as const,
  feed: ["feed"] as const,
  jobs: ["jobs"] as const,
};

export { DOMAIN_LIST_STALE_MS };
