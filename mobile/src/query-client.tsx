import { useEffect, useState, type ReactNode } from "react";
import {
  QueryClient,
  QueryClientProvider as TanStackQueryClientProvider,
  focusManager,
} from "@tanstack/react-query";
import { AppState, type AppStateStatus, Platform } from "react-native";

import { attachEncryptedQueries } from "./offline/query-cache";
import { isTransportFailure } from "./http";

const DOMAIN_LIST_STALE_MS = 60_000;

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
  const [client] = useState(() => {
    const instance = createQueryClient();
    if (accountKey !== "signed-out") attachEncryptedQueries(instance);
    return instance;
  });

  useEffect(() => {
    const subscription = AppState.addEventListener("change", onAppStateChange);
    return () => subscription.remove();
  }, []);

  useEffect(() => () => { void client.cancelQueries(); }, [client]);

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
  dataStorage: ["data-storage"] as const,
  quotes: ["quotes"] as const,
  quotesForChat: (chatId: string) => ["quotes", "chat", chatId] as const,
  projects: ["projects"] as const,
  project: (id: string) => ["projects", id] as const,
  businesses: ["businesses"] as const,
  businessHub: (id: string) => ["businesses", id] as const,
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
  responsibilities: ["responsibilities"] as const,
  wikiTrash: ["wiki", "trash"] as const,
  wikiPage: (id: string) => ["wiki", "page", id] as const,
  customAgents: ["custom-agents"] as const,
  agentTemplates: ["agent-templates"] as const,
  memories: ["memories"] as const,
  capabilities: ["capabilities"] as const,
  mailboxes: ["mailboxes"] as const,
  googleAccounts: ["google-accounts"] as const,
  usageSummary: ["usage-summary"] as const,
  billingStatus: ["billing-status"] as const,
  wikiRevisions: (id: string) => ["wiki", "revisions", id] as const,
  activity: (category: string) => ["activity", category] as const,
  feed: ["feed"] as const,
  jobs: ["jobs"] as const,
};

export { DOMAIN_LIST_STALE_MS };
