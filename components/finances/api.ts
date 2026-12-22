import { reviewBlocker } from "@/lib/finance/transaction-status";
import type { TaxPlanning } from "@/lib/finance/tax/planning-types";

export type FinanceAccount = {
  id: string;
  name: string;
  type: string;
  source: string;
  sourceLabel: string;
  currency: string;
  balance: number;
  balanceLabel: string;
  balanceAsOf: string | null;
  balanceWarning?: string | null;
  entityId?: string;
  entityName: string;
  inboxCount: number;
  unclearedCount: number;
  institutionName: string | null;
};

export type ArchivedAccount = Pick<FinanceAccount, "id" | "name" | "entityName"> & {
  entityId: string;
};

export type BankFeed = {
  id: string;
  institutionName: string;
  status: string;
  accountCount: number;
  reviewCount?: number;
  newAccountsAvailable?: boolean;
  lastSyncedAt: string | null;
  lastRefreshedAt: string | null;
  lastSuccessfulUpdate: string | null;
};

export type PlaidFeedsFreshness = import("@/lib/finance/plaid-freshness").PlaidFeedsFreshness;

export function bankFeedState(feed: BankFeed) {
  switch (feed.status) {
    case "error":
    case "retry":
      return "Update failed";
    case "login_required":
    case "reconnect":
      return "Reconnect required";
    case "importing":
    case "syncing":
      return "Importing";
    case "awaiting_bank":
      return "Waiting for bank";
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

export function bankSyncNotice(feeds: BankFeed[], failCount = 0) {
  const states = feeds.map(bankFeedState);
  const messages: string[] = [];
  if (failCount > 0) {
    messages.push(`${failCount} bank update${failCount === 1 ? "" : "s"} failed. Showing last available data.`);
  } else if (states.includes("Update failed")) {
    messages.push("Bank update failed. Showing last available data.");
  }
  if (states.includes("Reconnect required")) messages.push("Reconnect required.");
  if (states.includes("Check connection")) messages.push("Check bank connection.");
  if (states.includes("Waiting for bank")) messages.push("Waiting for bank updates.");
  if (states.includes("Importing")) messages.push("Importing transactions…");
  if (states.includes("Linked")) messages.push("Linked, awaiting first import.");
  if (feeds.some((feed) => feed.reviewCount)) messages.push("Some imported entries need attention.");
  return messages.join(" ");
}

export function isBankPending(feed: BankFeed) {
  return ["Waiting for bank", "Importing", "Linked"].includes(bankFeedState(feed));
}

export function hasFinanceHistory(
  accounts: readonly Pick<FinanceAccount, "id">[],
  feeds: readonly BankFeed[],
  archivedAccounts: readonly ArchivedAccount[] = [],
) {
  return Boolean(accounts.length || feeds.length || archivedAccounts.length);
}

export type FinanceEntity = {
  id: string;
  name: string;
  slug: string;
  taxClass: string;
  notes?: string | null;
  equity?: number | null;
  equityLabel?: string | null;
  lookThroughEquity?: number | null;
  lookThroughEquityLabel?: string | null;
  owners?: Array<{
    ownerEntityId: string;
    ownerName: string;
    percent: number;
  }>;
};

export type CategoryRow = {
  id: string;
  name: string;
  slug: string;
  code: string | null;
  sortOrder: number;
  monthActual: number;
  monthActualLabel: string;
};

export type CategoryGroup = {
  id: string;
  name: string;
  kind: string;
  slug: string;
  categories: CategoryRow[];
};

export type RegisterTransaction = {
  id: string;
  revision: string;
  plaidReviewReason?: string | null;
  date: string;
  memo: string | null;
  amount: number;
  amountLabel: string;
  type: string;
  balanceAfter?: number;
  balanceAfterLabel?: string;
  why?: string | null;
  pending: boolean;
  reconciledAt: string | null;
  status: "pending" | "inbox" | "categorized" | "cleared";
  account: { id: string; name: string; type: string } | null;
  category: {
    id: string;
    name: string;
    code: string | null;
    slug?: string;
    groupName: string | null;
    groupId?: string;
    groupSlug?: string;
    groupKind?: string;
  } | null;
  contact?: { id: string; name: string; kind: string } | null;
  merchant?: { id: string; name: string } | null;
  billId?: string | null;
  bill?: { id: string; name: string } | null;
  transferPairId?: string | null;
  counterpartyAccount?: { id: string; name: string; type: string } | null;
};

export type FinanceContact = {
  id: string;
  name: string;
  kind: string;
  notes: string | null;
};

export type FinanceMerchant = {
  id: string;
  name: string;
  domain: string | null;
  defaultContactId: string | null;
  defaultContact: { id: string; name: string } | null;
  defaultCategoryId: string | null;
  defaultCategory: { id: string; name: string; slug: string } | null;
  keys: Array<{ id: string; key: string }>;
};

export type FinanceBankRule = {
  id: string;
  name: string;
  matchType: string;
  pattern: string;
  merchantId: string | null;
  merchant: { id: string; name: string } | null;
  contactId: string | null;
  contact: { id: string; name: string } | null;
  categoryId: string | null;
  category: { id: string; name: string; slug: string } | null;
  why: string | null;
  enabled: boolean;
  sortOrder: number;
};

export type TransactionFilters = {
  q?: string;
  spendOnly?: boolean;
  accountId?: string;
  entityId?: string;
  categoryId?: string;
  inboxOnly?: boolean;
  groupId?: string;
  groupName?: string;
  year?: string;
  month?: string;
  from?: string;
  to?: string;
};

export type FilterOptions = {
  accounts: Array<{
    id: string;
    name: string;
    type: string;
    entityId: string;
    entityName: string;
  }>;
  entities: Array<{ id: string; name: string }>;
  categories: Array<{
    id: string;
    name: string;
    code: string | null;
    slug: string;
    groupName: string;
    groupKind: string;
  }>;
  bills?: Array<{
    id: string;
    name: string;
    categoryId: string;
  }>;
};

async function readJson<T>(response: Response): Promise<T> {
  const json = (await response.json().catch(() => null)) as
    | (T & { error?: string })
    | null;
  if (!response.ok) {
    throw new Error(json?.error ?? `Request failed (${response.status})`);
  }
  return json as T;
}

export async function fetchAccounts() {
  return readJson<{
    accounts: FinanceAccount[];
    feeds: BankFeed[];
    archivedAccounts: ArchivedAccount[];
    sandbox: boolean;
  }>(
    await fetch("/api/v1/accounts", { cache: "no-store" }),
  );
}

export async function fetchEntities() {
  return readJson<{ youId: string | null; entities: FinanceEntity[] }>(
    await fetch("/api/v1/entities", { cache: "no-store" }),
  );
}

export async function createEntity(input: {
  name: string;
  taxClass: string;
  notes?: string | null;
  ownerId?: string | null;
  percent?: number;
}) {
  return readJson<{ youId: string | null; entities: FinanceEntity[]; createdId: string }>(
    await fetch("/api/v1/entities", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function patchEntity(
  id: string,
  input: {
    name?: string;
    taxClass?: string;
    slug?: string;
    notes?: string | null;
  },
) {
  return readJson<{ youId: string | null; entities: FinanceEntity[] }>(
    await fetch(`/api/v1/entities/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function fetchCategories() {
  return readJson<{
    period: { year: number; month: number };
    groups: CategoryGroup[];
    groupOptions: Array<{ id: string; name: string; kind: string; slug: string }>;
  }>(await fetch("/api/v1/categories", { cache: "no-store" }));
}

export async function createCategory(input: {
  name: string;
  groupId: string;
}) {
  return readJson<{ groups: CategoryGroup[]; createdId: string }>(
    await fetch("/api/v1/categories", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function patchCategory(
  id: string,
  input: { name?: string; isArchived?: boolean },
) {
  return readJson<{ groups: CategoryGroup[] }>(
    await fetch(`/api/v1/categories/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function createCategoryGroup(input: {
  name: string;
  kind?: "lifestyle" | "cash_only";
}) {
  return readJson<{ groups: CategoryGroup[]; createdId: string }>(
    await fetch("/api/v1/categories/groups", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function patchCategoryGroup(
  id: string,
  input: { name?: string },
) {
  return readJson<{ groups: CategoryGroup[] }>(
    await fetch(`/api/v1/categories/groups/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function fetchSpendSummary(
  year: number,
  month: number,
  accountId?: string,
  entityId?: string,
) {
  const p = new URLSearchParams({
    year: String(year),
    month: String(month),
  });
  if (accountId) p.set("accountId", accountId);
  if (entityId) p.set("entityId", entityId);
  return readJson<import("@/lib/finance/spend-summary").MonthSpendSummary>(
    await fetch(`/api/v1/finances/spend-summary?${p.toString()}`, {
      cache: "no-store",
    }),
  );
}

export type PlanSummaryPayload = import("@/lib/finance/plan-summary").PlanSummaryPayload;

export async function fetchPlanSummary(year: number, month: number) {
  const p = new URLSearchParams({
    year: String(year),
    month: String(month),
  });
  return readJson<PlanSummaryPayload>(
    await fetch(`/api/v1/finances/plan-summary?${p.toString()}`, {
      cache: "no-store",
    }),
  );
}

export async function fetchBudget(year: number, month: number) {
  return readJson<import("@/lib/finance/budget-contract").BudgetSummary>(
    await fetch(`/api/v1/finances/budget?year=${year}&month=${month}`, { cache: "no-store" }),
  );
}

export async function saveBudget(input: import("@/lib/finance/budget-contract").BudgetChange) {
  return readJson<import("@/lib/finance/budget-contract").BudgetSummary>(
    await fetch("/api/v1/finances/budget", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function createMoneyGoal(input: {
  name: string;
  kind?: "save" | "spend";
  targetAmount: number;
  fundedAmount?: number;
  targetDate?: string | null;
  monthlySetAside?: number;
  notes?: string | null;
}) {
  return readJson<{
    goals: import("@/lib/finance/money-goals").MoneyGoalPayload[];
    createdId: string;
  }>(
    await fetch("/api/v1/money-goals", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function patchMoneyGoal(
  id: string,
  input: {
    name?: string;
    kind?: "save" | "spend";
    targetAmount?: number;
    fundedAmount?: number;
    targetDate?: string | null;
    monthlySetAside?: number;
    isActive?: boolean;
    notes?: string | null;
  },
) {
  return readJson<{
    goal: import("@/lib/finance/money-goals").MoneyGoalPayload;
  }>(
    await fetch(`/api/v1/money-goals/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function resolveBillSuggestion(
  id: string,
  action: import("@/lib/finance/bill-input").BillSuggestionAction,
) {
  return readJson<Record<string, unknown>>(
    await fetch(`/api/v1/bill-suggestions/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(action),
    }),
  );
}

export async function upsertFuturePlan(
  input: import("@/lib/finance/future-math").UpsertFuturePlanInput,
) {
  return readJson<import("@/lib/finance/future-math").FuturePayload>(
    await fetch("/api/v1/future", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export type FinanceBill = {
  id: string;
  name: string;
  amount: number;
  amountLabel: string;
  cadence: string;
  notes: string | null;
  nextDate: string | null;
  nextDateLabel: string | null;
  isActive: boolean;
  category: { id: string; name: string; groupName: string };
};

export async function fetchBills() {
  return readJson<{
    bills: FinanceBill[];
    categoryOptions: Array<{ id: string; label: string }>;
  }>(await fetch("/api/v1/bills", { cache: "no-store" }));
}

export async function createBill(input: {
  name: string;
  categoryId: string;
  amount: number;
  cadence?: string;
  notes?: string | null;
  nextDate?: string | null;
}) {
  return readJson<{
    bills: FinanceBill[];
    categoryOptions: Array<{ id: string; label: string }>;
    createdId: string;
  }>(
    await fetch("/api/v1/bills", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function patchBill(
  id: string,
  input: {
    name?: string;
    categoryId?: string;
    amount?: number;
    cadence?: string;
    notes?: string | null;
    nextDate?: string | null;
    isActive?: boolean;
  },
) {
  return readJson<{
    bills: FinanceBill[];
    categoryOptions: Array<{ id: string; label: string }>;
  }>(
    await fetch(`/api/v1/bills/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function fetchTransactions(
  params: URLSearchParams,
  opts?: { includeMeta?: boolean; signal?: AbortSignal },
) {
  const requestParams = new URLSearchParams(params.toString());
  if (opts?.includeMeta !== undefined) {
    requestParams.set("includeMeta", opts.includeMeta ? "1" : "0");
  }
  return readJson<{
    items: RegisterTransaction[];
    nextCursor: string | null;
    hasMore: boolean;
    filterOptions?: FilterOptions;
    freshness?: PlaidFeedsFreshness;
  }>(
    await fetch(`/api/v1/finances/transactions?${requestParams.toString()}`, {
      cache: "no-store",
      signal: opts?.signal,
    }),
  );
}

/** Rebuild the loaded window using fresh cursors, including both transfer legs. */
export async function refreshRegister(params: URLSearchParams, count: number, signal: AbortSignal) {
  const request = new URLSearchParams(params.toString());
  request.set("limit", String(Math.min(count, 100)));
  const first = await fetchTransactions(request, { includeMeta: true, signal });
  const items = [...first.items];
  let page = first;
  while (items.length < count && page.nextCursor) {
    request.set("cursor", page.nextCursor);
    request.set("limit", String(Math.min(count - items.length, 100)));
    page = await fetchTransactions(request, { includeMeta: false, signal });
    if (!page.items.length) break;
    items.push(...page.items);
  }
  return { ...first, items, nextCursor: page.nextCursor, hasMore: page.hasMore };
}

export class RegisterConflict extends Error {}

export async function patchTransaction(
  id: string,
  input: {
    expectedRevision?: string;
    learnMerchant?: boolean;
    categoryId?: string | null;
    contactId?: string | null;
    merchantId?: string | null;
    billId?: string | null;
    why?: string | null;
    type?: string;
    counterpartyAccountId?: string | null;
    reconcile?: boolean;
  },
) {
  const response = await fetch(`/api/v1/transactions/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (response.status === 409) {
    const body = await response.json().catch(() => null);
    throw new RegisterConflict(body?.error ?? "This transaction changed. Reload the register.");
  }
  return readJson<{ item: RegisterTransaction }>(response);
}

export async function fetchContacts() {
  return readJson<{ contacts: FinanceContact[] }>(
    await fetch("/api/v1/finances/contacts", { cache: "no-store" }),
  );
}

export async function createContact(input: {
  name: string;
  kind?: string;
  notes?: string | null;
}) {
  return readJson<{ contacts: FinanceContact[]; createdId: string }>(
    await fetch("/api/v1/finances/contacts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function patchContact(
  id: string,
  input: { name?: string; kind?: string; notes?: string | null },
) {
  return readJson<{ contacts: FinanceContact[] }>(
    await fetch(`/api/v1/finances/contacts/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function deleteContact(id: string) {
  return readJson<{ contacts: FinanceContact[] }>(
    await fetch(`/api/v1/finances/contacts/${id}`, { method: "DELETE" }),
  );
}

export async function fetchMerchants() {
  return readJson<{ merchants: FinanceMerchant[] }>(
    await fetch("/api/v1/finances/merchants", { cache: "no-store" }),
  );
}

export async function createMerchant(input: {
  name: string;
  defaultContactId?: string | null;
  defaultCategoryId?: string | null;
  keys?: string[];
}) {
  return readJson<{ merchants: FinanceMerchant[]; createdId: string }>(
    await fetch("/api/v1/finances/merchants", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function patchMerchant(
  id: string,
  input: {
    name?: string;
    defaultContactId?: string | null;
    defaultCategoryId?: string | null;
    keys?: string[];
  },
) {
  return readJson<{ merchants: FinanceMerchant[] }>(
    await fetch(`/api/v1/finances/merchants/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function deleteMerchant(id: string) {
  return readJson<{ merchants: FinanceMerchant[] }>(
    await fetch(`/api/v1/finances/merchants/${id}`, { method: "DELETE" }),
  );
}

export async function fetchBankRules() {
  return readJson<{ rules: FinanceBankRule[] }>(
    await fetch("/api/v1/finances/bank-rules", { cache: "no-store" }),
  );
}

export async function createBankRule(input: {
  name: string;
  matchType?: string;
  pattern: string;
  merchantId?: string | null;
  contactId?: string | null;
  categoryId?: string | null;
  why?: string | null;
  enabled?: boolean;
}) {
  return readJson<{ rules: FinanceBankRule[]; createdId: string }>(
    await fetch("/api/v1/finances/bank-rules", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function patchBankRule(
  id: string,
  input: {
    name?: string;
    matchType?: string;
    pattern?: string;
    merchantId?: string | null;
    contactId?: string | null;
    categoryId?: string | null;
    why?: string | null;
    enabled?: boolean;
    sortOrder?: number;
  },
) {
  return readJson<{ rules: FinanceBankRule[] }>(
    await fetch(`/api/v1/finances/bank-rules/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function deleteBankRule(id: string) {
  return readJson<{ rules: FinanceBankRule[] }>(
    await fetch(`/api/v1/finances/bank-rules/${id}`, { method: "DELETE" }),
  );
}

export async function reorderBankRules(orderedIds: string[]) {
  return readJson<{ rules: FinanceBankRule[] }>(
    await fetch("/api/v1/finances/bank-rules", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ orderedIds }),
    }),
  );
}

export type UnclearedItem = {
  id: string;
  pending?: boolean;
  plaidReviewReason?: string | null;
  date: string;
  memo: string | null;
  amount: number;
  amountLabel: string;
  type: string;
  why?: string | null;
  merchantKey?: string;
  category: { id: string; name: string; slug: string; groupKind?: string } | null;
  contact?: { id: string; name: string; kind: string } | null;
  merchant?: { id: string; name: string } | null;
  billId?: string | null;
  bill?: { id: string; name: string } | null;
  ruleMatch?: { id: string; name: string; sortOrder: number } | null;
};

/** Both the register and the review queue use the legacy clear flag for review only. */
export function reviewBlockReason(row: {
  pending?: boolean;
  plaidReviewReason?: string | null;
  status?: RegisterTransaction["status"];
  category: { id: string; slug?: string; groupKind?: string } | null;
}): string | null {
  return reviewBlocker({
    pending: Boolean(row.pending || row.status === "pending"),
    plaidReviewReason: row.plaidReviewReason,
    categoryId: row.status === "inbox" ? null : row.category?.id ?? null,
    categorySlug: row.category?.slug ?? null,
    groupKind: row.category?.groupKind,
    uncategorizedId: null,
  });
}

export async function fetchUncleared(accountId: string, cursor?: string | null) {
  const query = cursor ? `?${new URLSearchParams({ cursor })}` : "";
  return readJson<{
    accountId: string;
    items: UnclearedItem[];
    nextCursor: string | null;
    total: number;
  }>(
    await fetch(`/api/v1/accounts/${encodeURIComponent(accountId)}/uncleared${query}`, {
      cache: "no-store",
    }),
  );
}

export async function runFinanceClassify() {
  return readJson<{
    runId: string;
    dedupe?: { checked: number; collapsedCount: number; flaggedCount: number };
    categorize: { inboxCount: number; appliedCount: number };
    billMatch?: { checked: number; matchedCount: number };
    transfers?: { checked: number; pairedCount: number; flaggedCount: number };
    reconcile: { checked: number; clearedCount: number };
  }>(
    await fetch("/api/v1/finances/run-classify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }),
  );
}

export async function reconcileAccount(
  accountId: string,
  transactionIds: string[],
  reconciled = true,
) {
  return readJson<{
    accountId: string;
    updated: number;
    skipped: number;
    accountIds: string[];
  }>(
    await fetch(`/api/v1/accounts/${accountId}/reconcile`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ transactionIds, reconciled }),
    }),
  );
}

export async function createLinkToken(plaidItemId?: string) {
  return readJson<{
    linkToken?: string;
    env: string;
    sandbox?: boolean;
    error?: string;
  }>(
    await fetch("/api/v1/plaid/link-token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(plaidItemId ? { plaidItemId } : {}),
    }),
  );
}

type BankLinkResult = {
  itemId: string;
  feeds: BankFeed[];
  sync: { ok: boolean; status: string; error?: string };
  classificationQueued: boolean;
};

export async function exchangePlaid(input: {
  publicToken?: string;
  entityId?: string;
  institutionName?: string | null;
  plaidItemId?: string;
  relinkAccountId?: string;
}) {
  return readJson<BankLinkResult>(
    await fetch("/api/v1/plaid/exchange", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function sandboxLinkBank(entityId: string, relinkAccountId?: string) {
  return readJson<BankLinkResult>(
    await fetch("/api/v1/plaid/sandbox-link", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entityId, relinkAccountId }),
    }),
  );
}

export async function syncPlaidItem(id: string) {
  return readJson<{ feeds: BankFeed[]; classificationQueued: boolean; refreshSkipped?: string | null }>(
    await fetch(`/api/v1/plaid/items/${id}/sync`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }),
  );
}

/** Sync every linked bank. Pass allowRefresh:false for open-Finances catch-up. */
export async function syncAllPlaidFeeds(opts?: {
  allowRefresh?: boolean;
  forceRefresh?: boolean;
}) {
  return readJson<{
    itemCount: number;
    okCount: number;
    failCount: number;
    classificationQueued: boolean;
    feeds: BankFeed[];
    freshness: PlaidFeedsFreshness;
  }>(
    await fetch("/api/v1/plaid/sync-all", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        allowRefresh: opts?.allowRefresh ?? true,
        forceRefresh: opts?.forceRefresh ?? false,
      }),
    }),
  );
}

export async function removePlaidItem(id: string) {
  return readJson<{ ok: boolean; archived: boolean; revoked: boolean }>(
    await fetch(`/api/v1/plaid/items/${id}`, { method: "DELETE" }),
  );
}

export type TaxProfile = {
  filingStatus: string;
  residentState: string;
  legalName: string | null;
  occupation: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  phone: string | null;
  spouseLegalName: string | null;
  notes: string | null;
  hasSsn: boolean;
  ssnLast4: string | null;
  hasSpouseSsn: boolean;
  spouseSsnLast4: string | null;
};

export async function fetchTaxProfile() {
  return readJson<{ profile: TaxProfile }>(
    await fetch("/api/v1/tax/profile", { cache: "no-store" }),
  );
}

export async function putTaxProfile(input: {
  filingStatus?: string;
  residentState?: string;
  legalName?: string | null;
  occupation?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  phone?: string | null;
  spouseLegalName?: string | null;
  notes?: string | null;
  ssn?: string;
  spouseSsn?: string;
  clearSsn?: boolean;
  clearSpouseSsn?: boolean;
}) {
  return readJson<{ ok: boolean }>(
    await fetch("/api/v1/tax/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export type FinanceHomeListItem = {
  id: string;
  name: string;
  occupancy: string;
  isPrimary: boolean;
  city: string | null;
  region: string | null;
  locality: string | null;
  addressLabel: string | null;
  estimatedValue: number | null;
  estimatedValueLabel: string | null;
  monthlyPlan: number;
  monthlyPlanLabel: string;
  lineCount: number;
};

export type FinanceHomeDetail = {
  id: string;
  name: string;
  occupancy: string;
  isPrimary: boolean;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  locality: string | null;
  addressLabel: string | null;
  estimatedValue: number | null;
  estimatedValueLabel: string | null;
  notes: string | null;
  monthlyPlan: number;
  monthlyPlanLabel: string;
  lines: Array<{
    id: string;
    name: string;
    kind: string;
    kindLabel: string;
    provider: string | null;
    amount: number;
    amountLabel: string;
    cadence: string;
    nextDate: string | null;
    monthly: number;
    monthlyLabel: string;
  }>;
};

export async function fetchHomes() {
  return readJson<{ homes: FinanceHomeListItem[] }>(
    await fetch("/api/v1/homes", { cache: "no-store" }),
  );
}

export async function fetchHome(id: string) {
  return readJson<FinanceHomeDetail>(
    await fetch(`/api/v1/homes/${id}`, { cache: "no-store" }),
  );
}

export async function createHome(input: {
  name: string;
  occupancy?: string;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  estimatedValue?: number | null;
  notes?: string | null;
  isPrimary?: boolean;
}) {
  return readJson<FinanceHomeDetail>(
    await fetch("/api/v1/homes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function patchHome(
  id: string,
  input: {
    name?: string;
    occupancy?: string;
    addressLine1?: string | null;
    addressLine2?: string | null;
    city?: string | null;
    region?: string | null;
    postalCode?: string | null;
    estimatedValue?: number | null;
    notes?: string | null;
    isPrimary?: boolean;
  },
) {
  return readJson<FinanceHomeDetail>(
    await fetch(`/api/v1/homes/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function patchHomeLine(
  homeId: string,
  lineId: string,
  input: {
    name?: string;
    provider?: string | null;
    amount?: number;
    cadence?: string;
    nextDate?: string | null;
  },
) {
  return readJson<FinanceHomeDetail>(
    await fetch(`/api/v1/homes/${homeId}/lines/${lineId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export type FinanceVehicleListItem = {
  id: string;
  name: string;
  title: string;
  ownership: string;
  ownershipLabel: string;
  details: string | null;
  estimatedValue: number | null;
  estimatedValueLabel: string | null;
  monthlyPlan: number;
  monthlyPlanLabel: string;
  lineCount: number;
};

export type FinanceVehicleDetail = {
  id: string;
  name: string;
  title: string;
  ownership: string;
  ownershipLabel: string;
  make: string | null;
  model: string | null;
  year: number | null;
  estimatedValue: number | null;
  estimatedValueLabel: string | null;
  insuranceCarrier: string | null;
  insurancePolicyNumber: string | null;
  insuranceAmount: number | null;
  insuranceAmountLabel: string | null;
  insuranceCadence: string;
  insuranceRenewsOn: string | null;
  notes: string | null;
  monthlyPlan: number;
  monthlyPlanLabel: string;
};

export async function fetchVehicles() {
  return readJson<{ vehicles: FinanceVehicleListItem[] }>(
    await fetch("/api/v1/vehicles", { cache: "no-store" }),
  );
}

export async function fetchVehicle(id: string) {
  return readJson<FinanceVehicleDetail>(
    await fetch(`/api/v1/vehicles/${id}`, { cache: "no-store" }),
  );
}

export async function createVehicle(input: {
  name: string;
  ownership?: string;
  make?: string | null;
  model?: string | null;
  year?: number | null;
  estimatedValue?: number | null;
  notes?: string | null;
}) {
  return readJson<FinanceVehicleDetail>(
    await fetch("/api/v1/vehicles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function patchVehicle(
  id: string,
  input: {
    name?: string;
    ownership?: string;
    make?: string | null;
    model?: string | null;
    year?: number | null;
    estimatedValue?: number | null;
    insuranceCarrier?: string | null;
    insurancePolicyNumber?: string | null;
    insuranceAmount?: number | null;
    insuranceCadence?: string;
    insuranceRenewsOn?: string | null;
    notes?: string | null;
  },
) {
  return readJson<FinanceVehicleDetail>(
    await fetch(`/api/v1/vehicles/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export type HealthPlan = {
  id: string;
  carrier: string;
  planName: string;
  coverageType: string;
  year: number;
  premiumMonthly: number;
  premiumMonthlyLabel: string;
  deductible: number | null;
  deductibleLabel?: string | null;
  oopMax: number | null;
  oopMaxLabel?: string | null;
  hsaEligible?: boolean;
  categoryId?: string;
  categoryName: string | null;
  notes?: string | null;
};

export async function fetchHealth(year?: number) {
  const params = new URLSearchParams();
  if (year) params.set("year", String(year));
  const q = params.toString();
  return readJson<{
    year: number;
    plans: HealthPlan[];
  }>(await fetch(`/api/v1/health${q ? `?${q}` : ""}`, { cache: "no-store" }));
}

export async function createHealthPlan(input: {
  year: number;
  coverageType?: string;
  carrier: string;
  planName: string;
  premiumMonthly?: number;
  deductible?: number | null;
  oopMax?: number | null;
  hsaEligible?: boolean;
  notes?: string | null;
}) {
  return readJson<{ plan: HealthPlan }>(
    await fetch("/api/v1/health/plans", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function patchHealthPlan(
  id: string,
  input: {
    year?: number;
    coverageType?: string;
    carrier?: string;
    planName?: string;
    premiumMonthly?: number;
    deductible?: number | null;
    oopMax?: number | null;
    hsaEligible?: boolean;
    notes?: string | null;
  },
) {
  return readJson<{ plan: HealthPlan }>(
    await fetch(`/api/v1/health/plans/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export type IncomeStatementLine = {
  categoryId: string | null;
  name: string;
  code: string | null;
  groupName: string | null;
  amount: number;
  amountLabel: string;
};

export type IncomeMonthRow = {
  month: number;
  label: string;
  totalIncome: number;
  totalTaxes: number;
  operatingNet: number;
  netAfterTax: number;
  ytdIncome: number;
  ytdTaxes: number;
  totalIncomeLabel: string;
  totalTaxesLabel: string;
  operatingNetLabel: string;
  netAfterTaxLabel: string;
  ytdIncomeLabel: string;
  ytdTaxesLabel: string;
};

export type IncomeStatementPayload = {
  period: { kind: string; label: string; from: string; to: string };
  totals: {
    totalIncome: number;
    totalExpenses: number;
    totalTaxes: number;
    operatingNet: number;
    netAfterTax: number;
    totalIncomeLabel: string;
    totalExpensesLabel: string;
    totalTaxesLabel: string;
    operatingNetLabel: string;
    netAfterTaxLabel: string;
  };
  income: IncomeStatementLine[];
  expenses: IncomeStatementLine[];
  taxes: IncomeStatementLine[];
  expenseGroups: { name: string; amount: number; amountLabel: string }[];
  months?: IncomeMonthRow[];
};

export type TaxSummaryPayload = {
  year: number;
  planning?: TaxPlanning | null;
  returnFiledAt: string | null;
  activities: {
    id: string;
    label: string;
    formType: string;
    taxCharacter: string;
    profit: number;
    profitLabel: string;
    entityName: string | null;
  }[];
  limitations: string[];
  byKind?: {
    kind: string;
    label: string;
    income: number;
    incomeLabel: string;
    tax: number;
    taxLabel: string;
  }[];
  owedCurve?: {
    month: number;
    label: string;
    expectedTotal: number;
    expectedTotalLabel: string;
    stacks: {
      kind: string;
      label: string;
      amount: number;
      amountLabel: string;
    }[];
  }[];
};

export function taxPlanForYear(tax: Pick<TaxSummaryPayload, "year" | "planning">, year: number) {
  const plan = tax.planning;
  if (tax.year !== year || plan?.year !== year) return null;
  if (plan.status !== "estimate" && plan.status !== "partial") {
    return { ...plan, totals: null };
  }
  return plan;
}

export async function fetchIncomeStatement(year: number, accountId?: string, entityId?: string) {
  const params = new URLSearchParams({
    period: "ytd",
    year: String(year),
  });
  if (accountId) params.set("accountId", accountId);
  if (entityId) params.set("entityId", entityId);
  return readJson<IncomeStatementPayload>(
    await fetch(`/api/v1/income-statement?${params}`, { cache: "no-store" }),
  );
}

export async function fetchIncomeStatementMonth(year: number, month: number, accountId?: string, entityId?: string) {
  const params = new URLSearchParams({
    period: "month",
    year: String(year),
    month: String(month),
  });
  if (accountId) params.set("accountId", accountId);
  if (entityId) params.set("entityId", entityId);
  return readJson<IncomeStatementPayload>(
    await fetch(`/api/v1/income-statement?${params}`, { cache: "no-store" }),
  );
}

export async function fetchTaxSummary(year: number) {
  const params = new URLSearchParams({ year: String(year) });
  return readJson<TaxSummaryPayload>(
    await fetch(`/api/v1/tax/summary?${params}`, { cache: "no-store" }),
  );
}
