import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { HttpError } from "./http";
import { sessionInvalid } from "./session-store";
import { financeId, financeReady, financeStamp, localFinanceQuery, saveFinance } from "./offline/finance";
import { rowById } from "./offline/finance-book";
import { onlineManager } from "@tanstack/react-query";

function requireConnection() {
  if (!onlineManager.isOnline()) throw new Error("Reconnect to continue.");
}

export type MonthSpendCategory = {
  categoryId: string | null;
  groupId: string | null;
  name: string;
  groupName: string;
  amount: number;
};

export type MonthSpendGroup = {
  groupId: string | null;
  name: string;
  amount: number;
};

export type MonthSpendBill = {
  id: string;
  name: string;
  amount: number;
  amountLabel: string;
  monthlyExpected: number;
  monthlyExpectedLabel: string;
  cadence: string;
  nextDate: string | null;
  nextDateLabel: string | null;
  categoryId: string;
  categoryName: string;
  groupName: string;
  monthPaid: number;
  monthPaidLabel: string;
};

export type MonthSpendSummary = {
  year: number;
  month: number;
  label: string;
  from: string;
  to: string;
  totalSpent: number;
  totalSpentLabel: string;
  inboxSpent?: number;
  inboxSpentLabel?: string;
  groups: MonthSpendGroup[];
  categories: MonthSpendCategory[];
  bills?: MonthSpendBill[];
  billsMonthlyBurn?: number;
  billsMonthlyBurnLabel?: string;
  billsMonthPaid?: number;
  billsMonthPaidLabel?: string;
  billCategoryOptions?: Array<{ id: string; label: string }>;
};

export type FinancesTransaction = {
  id: string;
  revision?: string;
  manual?: boolean;
  localPending?: boolean;
  entityId?: string;
  currency?: string;
  plaidReviewReason?: string | null;
  date: string;
  memo: string | null;
  amount: number;
  amountLabel?: string;
  type: string;
  balanceAfter?: number;
  balanceAfterLabel?: string;
  why?: string | null;
  pending?: boolean;
  reconciledAt?: string | null;
  status?: "pending" | "inbox" | "categorized" | "cleared";
  account?: { id: string; name: string; type: string } | null;
  category?: {
    id: string;
    name: string;
    slug?: string;
    code?: string | null;
    groupName?: string | null;
    groupId?: string;
    groupSlug?: string;
    groupKind?: string;
  } | null;
  contact?: { id: string; name: string; kind?: string } | null;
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

export type FinancesTransactionsPayload = {
  items: FinancesTransaction[];
  freshness?: PlaidFeedsFreshness;
  nextCursor: string | null;
  hasMore?: boolean;
  filterOptions?: {
    accounts: Array<{ id: string; name: string; type: string }>;
    categories: Array<{
      id: string;
      name: string;
      slug: string;
      groupName: string;
    }>;
    bills?: Array<{
      id: string;
      name: string;
      categoryId: string;
    }>;
  };
};

export type FinanceAccount = {
  id: string;
  source?: string;
  name: string;
  type: string;
  currency: string;
  sourceLabel: string;
  balance?: number;
  balanceLabel: string;
  balanceWarning?: string | null;
  entityId?: string;
  entityName: string;
  inboxCount: number;
  unclearedCount: number;
  needsReconcile: boolean;
  institutionName: string | null;
};

export type BankFeed = {
  id: string;
  institutionName: string;
  status: string;
  accountCount: number;
  reviewCount?: number;
  newAccountsAvailable?: boolean;
  updatedAt: string;
  lastSyncedAt: string | null;
  lastRefreshedAt: string | null;
  lastSuccessfulUpdate: string | null;
};

export type PlaidFeedsFreshness = {
  asOf: string | null;
  lastRefreshedAt: string | null;
  staleItemCount: number;
  needsReconnectCount: number;
  itemCount: number;
};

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

export type CategoryGroup = {
  id: string;
  name: string;
  kind: string;
  slug: string;
  categories: Array<{
    id: string;
    name: string;
    slug: string;
    code: string | null;
    monthActualLabel: string;
  }>;
};

function authHeaders(): Record<string, string> {
  const credential = getAuthCookie();
  return {
    "content-type": "application/json",
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
  };
}

async function readJson<T>(response: Response): Promise<T> {
  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Sign in to view finances.");
  }
  const json = (await response.json().catch(() => null)) as
    | (T & { error?: string })
    | null;
  if (!response.ok) {
    throw new HttpError(json?.error ?? `Request failed (${response.status})`, response.status, null);
  }
  if (json == null) throw new HttpError("Incomplete finance response. Retry.", 502, null);
  return json;
}

export async function fetchMonthSpendSummary(input: {
  year: number;
  month: number;
  accountId?: string;
  entityId?: string;
}): Promise<MonthSpendSummary> {
  const params = new URLSearchParams({
    year: String(input.year),
    month: String(input.month),
  });
  if (input.accountId) params.set("accountId", input.accountId);
  if (input.entityId) params.set("entityId", input.entityId);
  const response = await fetch(
    `${AGENT_URL}/api/v1/finances/spend-summary?${params}`,
    { headers: authHeaders() },
  );
  return readJson<MonthSpendSummary>(response);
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

export async function fetchFinanceBills() {
  const response = await fetch(`${AGENT_URL}/api/v1/bills`, {
    headers: authHeaders(),
  });
  return readJson<{
    bills: FinanceBill[];
    categoryOptions: Array<{ id: string; label: string }>;
  }>(response);
}

export async function createFinanceBill(input: {
  name: string;
  categoryId: string;
  amount: number;
  cadence?: string;
  notes?: string | null;
  nextDate?: string | null;
}) {
  if (financeReady()) {
    const { id } = saveFinance("bill.create", input);
    return { ...localFinanceQuery(["finances-bills"]) as Awaited<ReturnType<typeof fetchFinanceBills>>, createdId: id };
  }
  const response = await fetch(`${AGENT_URL}/api/v1/bills`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{
    bills: FinanceBill[];
    categoryOptions: Array<{ id: string; label: string }>;
    createdId: string;
  }>(response);
}

export async function patchFinanceBill(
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
  if (financeReady()) {
    saveFinance("bill.patch", input, id);
    return localFinanceQuery(["finances-bills"]) as Awaited<ReturnType<typeof fetchFinanceBills>>;
  }
  const response = await fetch(`${AGENT_URL}/api/v1/bills/${id}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{
    bills: FinanceBill[];
    categoryOptions: Array<{ id: string; label: string }>;
  }>(response);
}

type UpcomingWindow = { count: number; total: number; totalLabel: string; unpricedCount?: number;
  estimatedTotalLabel?: string; estimatedCount?: number; estimatedTotal?: number };

export type PlanSummaryPayload = {
  year: number;
  month: number;
  monthLabel: string;
  upcoming: Array<{
    id: string;
    kind: string;
    estimated?: boolean;
    title: string;
    detail: string;
    date: string | null;
    dateLabel: string | null;
    amount: number | null;
    amountLabel: string | null;
    href: string;
  }>;
  upcomingNext30Days: UpcomingWindow;
  upcomingNext90Days: UpcomingWindow;
  confirmedUpcoming?: {
    upcoming: PlanSummaryPayload["upcoming"];
    upcomingNext30Days: UpcomingWindow;
    upcomingNext90Days: UpcomingWindow;
  };
  envelopes: Array<{
    categoryId: string;
    label: string;
    groupName: string;
    cashPlan: number;
    cashPlanLabel: string;
    cashActual: number;
    cashActualLabel: string;
    remaining: number;
    remainingLabel: string;
  }>;
  envelopeTotals: {
    planned: number;
    plannedLabel: string;
    actual: number;
    actualLabel: string;
    goalsSetAside: number;
    goalsSetAsideLabel: string;
    reserved: number;
    reservedLabel: string;
  };
  goals: Array<{
    id: string;
    name: string;
    kind: "save" | "spend";
    targetAmount: number;
    targetAmountLabel: string;
    fundedAmount: number;
    fundedAmountLabel: string;
    progressPercent: number;
    monthlySetAside: number;
    monthlySetAsideLabel: string;
    isActive: boolean;
  }>;
  billSuggestions: import("@/lib/finance/bill-input").BillSuggestionPayload[];
  lifestyle?: { rows: Array<{ categoryId: string; categoryName: string; groupKind: string; groupName: string }> };
  recentBillLinks: Array<{
    transactionId: string;
    memo: string | null;
    amountLabel: string;
    dateLabel: string;
    billName: string;
  }>;
  future: {
    plan: {
      monthlyContribution: number;
      strategyKey: string;
      horizonYears: number;
    };
    portfolio: {
      requiredNestEggLabel: string;
      fundedPercentLabel: string;
      gapLabel: string;
    };
    projection: {
      crossoverYearRealLabel: string | null;
      endingRealLabel: string;
    };
  };
};

export async function fetchPlanSummary(year: number, month: number) {
  const params = new URLSearchParams({
    year: String(year),
    month: String(month),
  });
  const response = await fetch(
    `${AGENT_URL}/api/v1/finances/plan-summary?${params}`,
    { headers: authHeaders() },
  );
  return readJson<PlanSummaryPayload>(response);
}

export async function fetchBudget(year: number, month: number) {
  const response = await fetch(`${AGENT_URL}/api/v1/finances/budget?year=${year}&month=${month}&cashFlow=1`, {
    headers: authHeaders(),
  });
  return readJson<import("@/lib/finance/budget-contract").BudgetSummary>(response);
}

export async function saveBudget(input: import("@/lib/finance/budget-contract").BudgetChange) {
  requireConnection();
  const response = await fetch(`${AGENT_URL}/api/v1/finances/budget?cashFlow=1`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<import("@/lib/finance/budget-contract").BudgetSummary>(response);
}

export async function createMoneyGoal(input: {
  name: string;
  kind?: "save" | "spend";
  targetAmount: number;
  fundedAmount?: number;
  monthlySetAside?: number;
}) {
  if (financeReady()) {
    const { book, id } = saveFinance("goal.create", input);
    return { goals: book.plan!.goals, createdId: id };
  }
  const response = await fetch(`${AGENT_URL}/api/v1/money-goals`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ goals: PlanSummaryPayload["goals"]; createdId: string }>(
    response,
  );
}

export async function patchMoneyGoal(
  id: string,
  input: {
    fundedAmount?: number;
    isActive?: boolean;
    monthlySetAside?: number;
  },
) {
  if (financeReady()) {
    const result = saveFinance("goal.patch", input, id);
    return { goal: rowById(result.book.plan!.goals, result.id) };
  }
  const response = await fetch(`${AGENT_URL}/api/v1/money-goals/${id}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ goal: PlanSummaryPayload["goals"][number] }>(response);
}

export async function resolveBillSuggestion(
  id: string,
  action: import("@/lib/finance/bill-input").BillSuggestionAction,
) {
  requireConnection();
  const response = await fetch(`${AGENT_URL}/api/v1/bill-suggestions/${id}`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(action),
  });
  return readJson<Record<string, unknown>>(response);
}

export async function upsertFuturePlan(input: {
  monthlyContribution?: number;
  strategyKey?: string;
}) {
  if (financeReady()) return saveFinance("future.patch", input, "default").book.plan!.future;
  const response = await fetch(`${AGENT_URL}/api/v1/future`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<Record<string, unknown>>(response);
}

export async function fetchFinancesTransactions(
  params: URLSearchParams,
  opts?: { includeMeta?: boolean },
): Promise<FinancesTransactionsPayload> {
  const requestParams = new URLSearchParams(params.toString());
  if (opts?.includeMeta !== undefined) {
    requestParams.set("includeMeta", opts.includeMeta ? "1" : "0");
  }
  const response = await fetch(
    `${AGENT_URL}/api/v1/finances/transactions?${requestParams.toString()}`,
    { headers: authHeaders() },
  );
  const payload = await readJson<{
    items?: FinancesTransaction[];
    freshness?: PlaidFeedsFreshness;
    nextCursor?: string | null;
    hasMore?: boolean;
    filterOptions?: FinancesTransactionsPayload["filterOptions"];
  }>(response);

  return {
    items: (payload.items ?? []).map((row) => ({
      ...row,
      amount: Number(row.amount),
      amountLabel: row.amountLabel,
      type: row.type,
      balanceAfter:
        row.balanceAfter === undefined ? undefined : Number(row.balanceAfter),
      balanceAfterLabel: row.balanceAfterLabel,
      why: row.why ?? null,
      pending: row.pending,
      reconciledAt: row.reconciledAt ?? null,
      status: row.status,
      account: row.account ?? null,
      category: row.category ?? null,
      contact: row.contact ?? null,
      merchant: row.merchant ?? null,
      counterpartyAccount: row.counterpartyAccount ?? null,
    })),
    nextCursor: payload.nextCursor ?? null,
    hasMore: payload.hasMore,
    freshness: payload.freshness,
    filterOptions: payload.filterOptions,
  };
}

export async function patchFinanceTransaction(
  id: string,
  input: {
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
  original?: FinancesTransaction,
) {
  if (input.reconcile !== undefined) {
    throw new HttpError("Confirm this review again while connected.", 409, null);
  }
  const { learnMerchant, ...fields } = input;
  if (learnMerchant) {
    const expectedRevision = confirmedRevision(original);
    return sendTransactionPatch(id, { ...fields, learnMerchant, expectedRevision });
  }
  if (financeReady() && original) {
    return { item: saveFinance("transaction.patch", fields, id, original).row! };
  }
  requireConnection();
  return sendTransactionPatch(id, { ...fields, expectedRevision: original?.revision });
}

// Neither review nor changing a merchant default belongs in the offline outbox.
function confirmedRevision(original?: FinancesTransaction) {
  requireConnection();
  if (!original?.revision || original.localPending || !financeStamp().endsWith("/")) {
    throw new HttpError("Sync changes and reopen this transaction before confirming.", 409, null);
  }
  return original.revision;
}

export async function reviewFinanceTransaction(
  id: string,
  reconcile: boolean,
  original: FinancesTransaction,
  edits?: Omit<Parameters<typeof patchFinanceTransaction>[1], "reconcile">,
) {
  return sendTransactionPatch(id, { ...edits, reconcile, expectedRevision: confirmedRevision(original) });
}

async function sendTransactionPatch(id: string, input: object) {
  const response = await fetch(`${AGENT_URL}/api/v1/transactions/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ item: FinancesTransaction }>(response);
}

export async function fetchFinanceContacts() {
  const response = await fetch(`${AGENT_URL}/api/v1/finances/contacts`, {
    headers: authHeaders(),
  });
  return readJson<{ contacts: FinanceContact[] }>(response);
}

export async function createFinanceContact(input: {
  name: string;
  kind?: string;
  notes?: string | null;
}) {
  if (financeReady()) {
    const { book, id } = saveFinance("contact.create", input);
    return { contacts: book.contacts, createdId: id };
  }
  const response = await fetch(`${AGENT_URL}/api/v1/finances/contacts`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ contacts: FinanceContact[]; createdId: string }>(response);
}

export async function patchFinanceContact(
  id: string,
  input: { name?: string; kind?: string; notes?: string | null },
) {
  if (financeReady()) return { contacts: saveFinance("contact.patch", input, id).book.contacts };
  const response = await fetch(`${AGENT_URL}/api/v1/finances/contacts/${id}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ contacts: FinanceContact[] }>(response);
}

export async function deleteFinanceContact(id: string) {
  if (financeReady()) return { contacts: saveFinance("contact.delete", {}, id).book.contacts };
  const response = await fetch(`${AGENT_URL}/api/v1/finances/contacts/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  return readJson<{ contacts: FinanceContact[] }>(response);
}

export async function fetchFinanceMerchants() {
  const response = await fetch(`${AGENT_URL}/api/v1/finances/merchants`, {
    headers: authHeaders(),
  });
  return readJson<{ merchants: FinanceMerchant[] }>(response);
}

export async function createFinanceMerchant(input: {
  name: string;
  defaultContactId?: string | null;
  defaultCategoryId?: string | null;
  keys?: string[];
}) {
  if (financeReady()) {
    const { book, id } = saveFinance("merchant.create", input);
    return { merchants: book.merchants, createdId: id };
  }
  const response = await fetch(`${AGENT_URL}/api/v1/finances/merchants`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ merchants: FinanceMerchant[]; createdId: string }>(
    response,
  );
}

export async function patchFinanceMerchant(
  id: string,
  input: {
    name?: string;
    defaultContactId?: string | null;
    defaultCategoryId?: string | null;
    keys?: string[];
  },
) {
  if (financeReady()) return { merchants: saveFinance("merchant.patch", input, id).book.merchants };
  const response = await fetch(`${AGENT_URL}/api/v1/finances/merchants/${id}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ merchants: FinanceMerchant[] }>(response);
}

export async function deleteFinanceMerchant(id: string) {
  if (financeReady()) return { merchants: saveFinance("merchant.delete", {}, id).book.merchants };
  const response = await fetch(`${AGENT_URL}/api/v1/finances/merchants/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  return readJson<{ merchants: FinanceMerchant[] }>(response);
}

export async function fetchFinanceBankRules() {
  const response = await fetch(`${AGENT_URL}/api/v1/finances/bank-rules`, {
    headers: authHeaders(),
  });
  return readJson<{ rules: FinanceBankRule[] }>(response);
}

export async function createFinanceBankRule(input: {
  name: string;
  matchType?: string;
  pattern: string;
  merchantId?: string | null;
  contactId?: string | null;
  categoryId?: string | null;
  why?: string | null;
  enabled?: boolean;
}) {
  if (financeReady()) {
    const { book, id } = saveFinance("rule.create", input);
    return { rules: book.rules, createdId: id };
  }
  const response = await fetch(`${AGENT_URL}/api/v1/finances/bank-rules`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ rules: FinanceBankRule[]; createdId: string }>(response);
}

export async function patchFinanceBankRule(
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
  if (financeReady()) return { rules: saveFinance("rule.patch", input, id).book.rules };
  const response = await fetch(`${AGENT_URL}/api/v1/finances/bank-rules/${id}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ rules: FinanceBankRule[] }>(response);
}

export async function deleteFinanceBankRule(id: string) {
  if (financeReady()) return { rules: saveFinance("rule.delete", {}, id).book.rules };
  const response = await fetch(`${AGENT_URL}/api/v1/finances/bank-rules/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  return readJson<{ rules: FinanceBankRule[] }>(response);
}

export async function reorderFinanceBankRules(orderedIds: string[]) {
  if (financeReady()) return { rules: saveFinance("rules.reorder", { orderedIds }, "all").book.rules };
  const response = await fetch(`${AGENT_URL}/api/v1/finances/bank-rules`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ orderedIds }),
  });
  return readJson<{ rules: FinanceBankRule[] }>(response);
}

export async function fetchFinanceAccounts() {
  const response = await fetch(`${AGENT_URL}/api/v1/accounts`, {
    headers: authHeaders(),
  });
  return readJson<{
    accounts: FinanceAccount[];
    feeds: BankFeed[];
    archivedAccounts?: { id: string; name: string; entityId: string; entityName: string; currency: string }[];
    sandbox?: boolean;
  }>(response);
}

export async function fetchFinanceEntities() {
  const response = await fetch(`${AGENT_URL}/api/v1/entities`, {
    headers: authHeaders(),
  });
  return readJson<{ youId: string | null; entities: FinanceEntity[] }>(
    response,
  );
}

export async function createFinanceEntity(input: {
  name: string;
  taxClass: string;
  notes?: string | null;
  ownerId?: string | null;
  percent?: number;
}) {
  if (financeReady()) {
    const { book, id } = saveFinance("entity.create", input);
    return { ...book.entities, createdId: id };
  }
  const response = await fetch(`${AGENT_URL}/api/v1/entities`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{
    youId: string | null;
    entities: FinanceEntity[];
    createdId: string;
  }>(response);
}

export async function patchFinanceEntity(
  id: string,
  input: {
    name?: string;
    taxClass?: string;
    slug?: string;
    notes?: string | null;
  },
) {
  if (financeReady()) return saveFinance("entity.patch", input, id).book.entities;
  const response = await fetch(`${AGENT_URL}/api/v1/entities/${id}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ youId: string | null; entities: FinanceEntity[] }>(
    response,
  );
}

export async function fetchFinanceCategories() {
  const response = await fetch(`${AGENT_URL}/api/v1/categories`, {
    headers: authHeaders(),
  });
  return readJson<{
    period: { year: number; month: number };
    groups: CategoryGroup[];
  }>(response);
}

export async function createFinanceCategory(input: {
  name: string;
  groupId: string;
}) {
  if (financeReady()) {
    const { book, id } = saveFinance("category.create", input);
    return { groups: book.groups, createdId: id };
  }
  const response = await fetch(`${AGENT_URL}/api/v1/categories`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ groups: CategoryGroup[]; createdId: string }>(response);
}

export async function patchFinanceCategory(
  id: string,
  input: { name?: string; isArchived?: boolean },
) {
  if (financeReady()) return { groups: saveFinance("category.patch", input, id).book.groups };
  const response = await fetch(`${AGENT_URL}/api/v1/categories/${id}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ groups: CategoryGroup[] }>(response);
}

export async function createFinanceCategoryGroup(input: { name: string }) {
  if (financeReady()) {
    const { book, id } = saveFinance("group.create", input);
    return { groups: book.groups, createdId: id };
  }
  const response = await fetch(`${AGENT_URL}/api/v1/categories/groups`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ groups: CategoryGroup[]; createdId: string }>(response);
}

export async function patchFinanceCategoryGroup(
  id: string,
  input: { name?: string; code?: string | null },
) {
  if (financeReady()) return { groups: saveFinance("group.patch", input, id).book.groups };
  const response = await fetch(`${AGENT_URL}/api/v1/categories/groups/${id}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ groups: CategoryGroup[] }>(response);
}

export type UnclearedItem = {
  id: string;
  plaidReviewReason?: string | null;
  date: string;
  memo: string | null;
  amountLabel: string;
  amount?: number;
  type?: string;
  why?: string | null;
  merchantKey?: string;
  category: { id: string; name: string; slug: string; groupKind?: string } | null;
  contact?: { id: string; name: string; kind?: string } | null;
  merchant?: { id: string; name: string } | null;
  billId?: string | null;
  bill?: { id: string; name: string } | null;
  ruleMatch?: { id: string; name: string; sortOrder: number } | null;
};

export async function fetchUncleared(accountId: string, cursor?: string | null) {
  const suffix = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const response = await fetch(
    `${AGENT_URL}/api/v1/accounts/${accountId}/uncleared${suffix}`,
    { headers: authHeaders() },
  );
  return readJson<{
    items: UnclearedItem[];
    total: number;
    nextCursor: string | null;
  }>(response);
}

export async function runFinanceClassify() {
  requireConnection();
  const response = await fetch(`${AGENT_URL}/api/v1/finances/run-classify`, {
    method: "POST",
    headers: authHeaders(),
    body: "{}",
  });
  return readJson<{
    runId: string;
    dedupe?: { checked: number; collapsedCount: number };
    categorize: { inboxCount: number; appliedCount: number };
    billMatch?: { checked: number; matchedCount: number };
    transfers?: { checked: number; pairedCount: number };
    reconcile: { checked: number; clearedCount: number };
  }>(response);
}

export async function reconcileFinanceAccount(
  accountId: string,
  transactionIds: string[],
) {
  requireConnection();
  const response = await fetch(
    `${AGENT_URL}/api/v1/accounts/${accountId}/reconcile`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ transactionIds, reconciled: true }),
    },
  );
  return readJson<{
    updated: number;
    skipped: number;
    reasons?: Record<string, number>;
    skippedRows?: { id: string; reason: string }[];
  }>(response);
}

export async function createPlaidLinkToken(plaidItemId?: string) {
  requireConnection();
  const response = await fetch(`${AGENT_URL}/api/v1/plaid/link-token`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(plaidItemId ? { plaidItemId } : {}),
  });
  return readJson<{
    linkToken?: string;
    env: string;
    sandbox?: boolean;
    error?: string;
  }>(response);
}

export async function exchangePlaidToken(input: {
  publicToken?: string;
  entityId?: string;
  institutionName?: string | null;
  plaidItemId?: string;
  relinkAccountId?: string;
}) {
  requireConnection();
  const response = await fetch(`${AGENT_URL}/api/v1/plaid/exchange`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{
    itemId: string;
    feeds: BankFeed[];
    sync?: { syncError?: string; ok?: boolean };
    syncError?: string;
  }>(response);
}

export async function sandboxLinkFinanceBank(entityId: string) {
  requireConnection();
  const response = await fetch(`${AGENT_URL}/api/v1/plaid/sandbox-link`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ entityId }),
  });
  return readJson<{
    itemId: string;
    feeds: BankFeed[];
    accounts: FinanceAccount[];
  }>(response);
}

export async function syncFinancePlaidItem(id: string, allowRefresh = true) {
  requireConnection();
  const response = await fetch(`${AGENT_URL}/api/v1/plaid/items/${id}/sync`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ allowRefresh }),
  });
  return readJson<{ ok?: boolean }>(response);
}

/** Sync every linked bank. Pass allowRefresh:false for open-Finances catch-up. */
export async function syncAllPlaidFeeds(opts?: {
  allowRefresh?: boolean;
  forceRefresh?: boolean;
}) {
  requireConnection();
  const response = await fetch(`${AGENT_URL}/api/v1/plaid/sync-all`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      allowRefresh: opts?.allowRefresh ?? true,
      forceRefresh: opts?.forceRefresh ?? false,
    }),
  });
  return readJson<{
    itemCount: number;
    okCount: number;
    failCount: number;
    feeds: BankFeed[];
    freshness: PlaidFeedsFreshness;
  }>(response);
}

export async function removeFinancePlaidItem(id: string) {
  requireConnection();
  const response = await fetch(`${AGENT_URL}/api/v1/plaid/items/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  return readJson<{ ok: boolean; revoked: boolean }>(response);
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
  const response = await fetch(`${AGENT_URL}/api/v1/tax/profile`, {
    headers: authHeaders(),
  });
  return readJson<{ profile: TaxProfile }>(response);
}

export async function putTaxProfile(input: Record<string, unknown>) {
  if (financeReady() && !("ssn" in input || "spouseSsn" in input || "clearSsn" in input || "clearSpouseSsn" in input)) {
    saveFinance("profile.patch", input, "default");
    return { ok: true };
  }
  requireConnection();
  const response = await fetch(`${AGENT_URL}/api/v1/tax/profile`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ ok: boolean }>(response);
}

export type FinanceHomeListItem = {
  id: string;
  name: string;
  occupancy: string;
  isPrimary: boolean;
  locality: string | null;
  addressLabel: string | null;
  estimatedValueLabel: string | null;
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
  estimatedValue: number | null;
  notes: string | null;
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
  }>;
};

export async function fetchFinanceHomes() {
  const response = await fetch(`${AGENT_URL}/api/v1/homes`, {
    headers: authHeaders(),
  });
  return readJson<{ homes: FinanceHomeListItem[] }>(response);
}

export async function fetchFinanceHome(id: string) {
  id = financeId(id);
  const response = await fetch(`${AGENT_URL}/api/v1/homes/${id}`, {
    headers: authHeaders(),
  });
  return readJson<FinanceHomeDetail>(response);
}

export async function createFinanceHome(input: Record<string, unknown>) {
  if (financeReady()) {
    const { id, book } = saveFinance("home.create", input);
    return book.home[id];
  }
  const response = await fetch(`${AGENT_URL}/api/v1/homes`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<FinanceHomeDetail>(response);
}

export async function patchFinanceHome(
  id: string,
  input: Record<string, unknown>,
) {
  if (financeReady()) {
    const result = saveFinance("home.patch", input, id);
    return result.book.home[result.id];
  }
  const response = await fetch(`${AGENT_URL}/api/v1/homes/${id}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<FinanceHomeDetail>(response);
}

export async function patchFinanceHomeLine(
  homeId: string,
  lineId: string,
  input: Record<string, unknown>,
) {
  if (financeReady()) {
    const key = financeId(homeId);
    return saveFinance("line.patch", { ...input, homeId: key }, lineId).book.home[key];
  }
  const response = await fetch(
    `${AGENT_URL}/api/v1/homes/${homeId}/lines/${lineId}`,
    {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify(input),
    },
  );
  return readJson<FinanceHomeDetail>(response);
}

export type FinanceVehicleListItem = {
  id: string;
  name: string;
  title: string;
  ownershipLabel: string;
  details: string | null;
  estimatedValueLabel: string | null;
  monthlyPlanLabel: string;
};

export type FinanceVehicleDetail = {
  id: string;
  name: string;
  ownership: string;
  make: string | null;
  model: string | null;
  year: number | null;
  estimatedValue: number | null;
  insuranceCarrier: string | null;
  insurancePolicyNumber: string | null;
  insuranceAmount: number | null;
  insuranceCadence: string;
  insuranceRenewsOn: string | null;
  notes: string | null;
};

export async function fetchFinanceVehicles() {
  const response = await fetch(`${AGENT_URL}/api/v1/vehicles`, {
    headers: authHeaders(),
  });
  return readJson<{ vehicles: FinanceVehicleListItem[] }>(response);
}

export async function fetchFinanceVehicle(id: string) {
  id = financeId(id);
  const response = await fetch(`${AGENT_URL}/api/v1/vehicles/${id}`, {
    headers: authHeaders(),
  });
  return readJson<FinanceVehicleDetail>(response);
}

export async function createFinanceVehicle(input: Record<string, unknown>) {
  if (financeReady()) {
    const { id, book } = saveFinance("vehicle.create", input);
    return book.vehicle[id];
  }
  const response = await fetch(`${AGENT_URL}/api/v1/vehicles`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<FinanceVehicleDetail>(response);
}

export async function patchFinanceVehicle(
  id: string,
  input: Record<string, unknown>,
) {
  if (financeReady()) {
    const result = saveFinance("vehicle.patch", input, id);
    return result.book.vehicle[result.id];
  }
  const response = await fetch(`${AGENT_URL}/api/v1/vehicles/${id}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<FinanceVehicleDetail>(response);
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
  oopMax: number | null;
  hsaEligible?: boolean;
  categoryName: string | null;
  notes?: string | null;
};

export async function fetchFinanceHealth(year?: number) {
  const params = new URLSearchParams();
  if (year) params.set("year", String(year));
  const q = params.toString();
  const response = await fetch(
    `${AGENT_URL}/api/v1/health${q ? `?${q}` : ""}`,
    { headers: authHeaders() },
  );
  return readJson<{ year: number; plans: HealthPlan[] }>(response);
}

export async function createFinanceHealthPlan(input: Record<string, unknown>) {
  if (financeReady()) {
    const { id, book } = saveFinance("health.create", input);
    return { plan: rowById(book.health!.plans, id) };
  }
  const response = await fetch(`${AGENT_URL}/api/v1/health/plans`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ plan: HealthPlan }>(response);
}

export async function patchFinanceHealthPlan(
  id: string,
  input: Record<string, unknown>,
) {
  if (financeReady()) {
    const result = saveFinance("health.patch", input, id);
    return { plan: rowById(result.book.health!.plans, result.id) };
  }
  const response = await fetch(`${AGENT_URL}/api/v1/health/plans/${id}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return readJson<{ plan: HealthPlan }>(response);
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
  planning?: import("../../lib/finance/tax/planning-types").TaxPlanning | null;
  year: number;
  years: number[];
  hasParams: boolean;
  paramsHint: string | null;
  byKind?: {
    kind: string;
    label: string;
    income: number;
    incomeLabel: string;
    tax: number;
    taxLabel: string;
  }[];
  byCharacter?: {
    character: string;
    kind: string;
    kindLabel: string;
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
  liability: {
    federal: number;
    state: number;
    local: number;
    total: number;
    federalLabel: string;
    stateLabel: string;
    localLabel: string;
    totalLabel: string;
    safeHarborFederal: number;
    safeHarborFederalLabel: string;
  } | null;
  quarterly: {
    federal: number;
    state: number;
    total: number;
    federalLabel: string;
    stateLabel: string;
    totalLabel: string;
  } | null;
  remaining: {
    federal: number;
    state: number;
    total: number;
    federalLabel: string;
    stateLabel: string;
    totalLabel: string;
  } | null;
  fileDue: string;
  fileDueLabel: string;
  extensionDue: string;
  extensionDueLabel: string;
  dues: {
    quarter: number;
    label: string;
    federal: string;
    state: string;
    federalLabel: string;
    stateLabel: string;
  }[];
  returnFiledAt: string | null;
  yearProfile: {
    year: number;
    filingStatus: string;
    residentState: string;
    returnFiledAt: string | null;
  };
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
  notes: string[];
  filer: {
    filingStatus: string;
    residentState: string;
  };
};

export async function fetchIncomeStatement(
  year: number,
  accountId?: string,
  entityId?: string,
): Promise<IncomeStatementPayload> {
  const params = new URLSearchParams({
    period: "ytd",
    year: String(year),
  });
  if (accountId) params.set("accountId", accountId);
  if (entityId) params.set("entityId", entityId);
  const response = await fetch(
    `${AGENT_URL}/api/v1/income-statement?${params}`,
    { headers: authHeaders() },
  );
  return readJson<IncomeStatementPayload>(response);
}

export async function fetchIncomeStatementMonth(
  year: number,
  month: number,
  accountId?: string,
  entityId?: string,
): Promise<IncomeStatementPayload> {
  const params = new URLSearchParams({
    period: "month",
    year: String(year),
    month: String(month),
  });
  if (accountId) params.set("accountId", accountId);
  if (entityId) params.set("entityId", entityId);
  const response = await fetch(
    `${AGENT_URL}/api/v1/income-statement?${params}`,
    { headers: authHeaders() },
  );
  return readJson<IncomeStatementPayload>(response);
}

export async function fetchTaxSummary(
  year: number,
): Promise<TaxSummaryPayload> {
  const params = new URLSearchParams({ year: String(year) });
  const response = await fetch(`${AGENT_URL}/api/v1/tax/summary?${params}`, {
    headers: authHeaders(),
  });
  return readJson<TaxSummaryPayload>(response);
}
