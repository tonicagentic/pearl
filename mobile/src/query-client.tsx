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
  writeDomainSnapshot,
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

async function hydrateDomainQueries(
  client: QueryClient,
  accountKey: string,
): Promise<void> {
  if (!accountKey || accountKey === "signed-out") return;

  const [projects, goals] = await Promise.all([
    readDomainSnapshot<ProjectDto>(accountKey, "projects"),
    readDomainSnapshot<GoalDto>(accountKey, "goals"),
  ]);

  if (projects?.items) {
    client.setQueryData(queryKeys.projects, projects.items);
  }
  if (goals?.items) {
    client.setQueryData(queryKeys.goals, goals.items);
  }
}

function attachDomainSnapshotPersistence(
  client: QueryClient,
  accountKey: string,
): () => void {
  if (!accountKey || accountKey === "signed-out") return () => {};

  return client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated") return;
    const query = event.query;
    if (query.state.status !== "success") return;
    const data = query.state.data;
    if (!Array.isArray(data)) return;
    const key = query.queryKey;
    if (key.length === 1 && key[0] === "projects") {
      void writeDomainSnapshot(
        accountKey,
        "projects",
        data as readonly ProjectDto[],
      );
    } else if (key.length === 1 && key[0] === "goals") {
      void writeDomainSnapshot(
        accountKey,
        "goals",
        data as readonly GoalDto[],
      );
    }
  });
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
    void hydrateDomainQueries(client, accountKey);
    return attachDomainSnapshotPersistence(client, accountKey);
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
  connectionGrants: ["connection-grants"] as const,
  connectedAgents: ["connected-agents"] as const,
  skills: ["skills"] as const,
  pluginCatalog: (kind: string) => ["plugin-catalog", kind] as const,
  financesMonth: (year: number, month: number, accountId?: string) =>
    ["finances", year, month, accountId ?? "all"] as const,
  financesAccounts: ["finances-accounts"] as const,
  financesTransactions: (params: string) =>
    ["finances-transactions", params] as const,
  financesIncome: (year: number) => ["finances-income", year] as const,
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
  wikiRevisions: (id: string) => ["wiki", "revisions", id] as const,
};

export { DOMAIN_LIST_STALE_MS };
