import { onlineManager, QueryClient } from "@tanstack/react-query";
import { executeAction, queuedActions, replaceReference } from "@/src/offline/actions";
import { financeReady, localFinanceQuery, localTransactions, saveFinance, syncFinance } from "@/src/offline/finance";
import { createFinanceCategory, createFinanceCategoryGroup, patchFinanceTransaction, reviewFinanceTransaction, type MonthSpendSummary } from "@/src/finances-client";
import { saveTaxInputs, type TaxInputs } from "@/src/finance-tax-inputs";
import type { FilingReview } from "@/src/finance-tax-documents";

const mockRecords = new Map<string, string>();
let mockScope: object | undefined;
let mockCounter = 0;
const mockGet = jest.fn();
jest.mock("expo-crypto", () => ({ randomUUID: () => `uuid-${++mockCounter}` }));
jest.mock("@/src/eve-transport", () => ({ getAuthCookie: () => "token" }));
jest.mock("@/src/http", () => ({
  ...jest.requireActual("@/src/http"),
  authedJson: (...args: unknown[]) => mockGet(...args),
}));
jest.mock("@/src/offline/store", () => ({
  hasStore: () => !!mockScope, currentStore: () => mockScope,
  getLocal: (key: string) => mockRecords.has(key) ? JSON.parse(mockRecords.get(key)!) : undefined,
  listLocal: (prefix: string) => [...mockRecords].filter(([key]) => key.startsWith(prefix))
    .map(([key, value]) => ({ key, value: JSON.parse(value) })),
  putLocal: (key: string, data: unknown) => mockRecords.set(key, JSON.stringify(data)),
  removeLocal: (key: string) => mockRecords.delete(key),
  transaction: (fn: () => unknown) => fn(),
}));

const account = { id: "cash", name: "Cash", currency: "USD", type: "bank", source: "manual",
  balance: 42, entityId: "home", unclearedCount: 1, inboxCount: 1 };
const older = { id: "old", revision: "r", manual: true, amount: -12.34, memo: "Old coffee", date: "2020-06-01T00:00:00.000Z",
  type: "expense", account, entityId: "home", currency: "USD", pending: false };
const cat = { id: "food", name: "Dining", slug: "dining", code: null };
const readSpend = () => localFinanceQuery(["finances", 2020, 6, "all"]) as MonthSpendSummary;
const rows = (query = "") => localTransactions(new URLSearchParams(query), true)?.items;
const sync = () => syncFinance(new AbortController().signal);
let interrupted = false;
let version = "v1";

function server(path: string) {
  const url = new URL(path, "https://example.test");
  const year = Number(url.searchParams.get("year"));
  switch (url.pathname.slice("/api/v1/".length)) {
    case "finances/offline":
      if (!url.searchParams.has("history")) return { stamp: version, versions: { "group:g": "g", "category:food": "c", "rules:all": "r" } };
      if (url.searchParams.has("cursor")) {
        if (interrupted) throw new TypeError("Network request failed");
        return { items: version === "v1" ? [older] : [], nextCursor: null };
      }
      return { items: Array.from({ length: 100 }, (_, i) => ({ ...older, id: `p-${i}`, memo: "Pending", pending: true })),
        nextCursor: "2020-06-01|p-99", hasMore: true };
    case "accounts": return { accounts: [account], feeds: [] };
    case "categories": return { groups: [{ id: "g", name: "Food", slug: "food", kind: "lifestyle", categories: [cat] }] };
    case "entities": return { youId: "home", entities: [] };
    case "homes": return { homes: [] };
    case "vehicles": return { vehicles: [] };
    case "bills": return { bills: [] };
    case "finances/contacts": return { contacts: [] };
    case "finances/merchants": return { merchants: [] };
    case "finances/bank-rules": return { rules: [] };
    case "health": return { plans: [] };
    case "finances/plan-summary": return { year, month: Number(url.searchParams.get("month")), goals: [],
      envelopes: [], envelopeTotals: { planned: 0 }, upcoming: [],
      upcomingNext30Days: { count: 0, total: 0, totalLabel: "$0" }, upcomingNext90Days: { count: 0, total: 0, totalLabel: "$0" },
      confirmedUpcoming: { upcoming: [], upcomingNext30Days: { count: 0, total: 0, totalLabel: "$0" },
        upcomingNext90Days: { count: 0, total: 0, totalLabel: "$0" } } };
    case "accounts/cash/statements": return { statements: [{ id: "s" }] };
    case "tax/profile": return { profile: {} };
    case "tax/years": return { years: [2020] };
    case "tax/year-setup": return { year, revision: "r", profile: {}, activities: [], gains: [], expenses: [] };
    case "tax/events": return { payments: [], candidates: [] };
    case "tax/documents": return { year, documents: [] };
    case "tax/summary": return { year };
    default: throw new Error(`Unexpected network operation: ${path}`);
  }
}

beforeEach(() => {
  mockScope = {};
  version = "v1";
  interrupted = false;
  mockRecords.clear();
  mockGet.mockReset().mockImplementation(async (path: string) => server(path));
});

test("resumes after interruption, exposes only complete history, and removes deleted rows on refresh", async () => {
  interrupted = true;
  await expect(sync()).rejects.toThrow("Network request failed");
  expect(financeReady()).toBe(false);
  expect(rows()).toBeUndefined();
  interrupted = false;
  await sync();
  expect(mockGet.mock.calls.filter(([path]) => path.endsWith("history=1"))).toHaveLength(1);
  expect(rows()).toHaveLength(101);
  expect(rows("q=coffee&entityId=home&accountId=cash")).toHaveLength(1);
  expect(rows("q=coffee&from=2020-06-02")).toHaveLength(0);
  expect(readSpend().inboxSpent).toBe(12.34);
  version = "v2";
  interrupted = true;
  await expect(sync()).rejects.toThrow();
  expect(rows()).toHaveLength(101);
  interrupted = false;
  await sync();
  expect(rows()).toHaveLength(100);
});

test("linked local creates, classification, corrections and tombstones affect cold-start totals without network", async () => {
  await sync();
  mockGet.mockClear();
  const group = await createFinanceCategoryGroup({ name: "Coffee" });
  const category = await createFinanceCategory({ groupId: group.createdId, name: "Cafes" });
  await patchFinanceTransaction("old", { categoryId: category.createdId }, older);
  const created = saveFinance("transaction.create", { accountId: "cash", memo: "Lunch", type: "expense", amount: 8.11,
    date: "2020-06-01", categoryId: "food" });
  mockScope = {};
  expect(readSpend()).toMatchObject({ totalSpent: 20.45, inboxSpent: 0 });
  expect(localFinanceQuery(["finances-income", 2020])).toMatchObject({ totals: { totalExpenses: 20.45 } });
  expect(localFinanceQuery(["finances-accounts"])).toMatchObject({ accounts: [{ balance: 33.89 }] });
  expect(rows(`groupId=${group.createdId}&spendOnly=1`)?.map(r => r.id)).toEqual(["old"]);
  saveFinance("transaction.correct", { date: "2020-06-01", type: "expense", amount: 9.01 }, created.id);
  expect(readSpend().totalSpent).toBe(21.35);
  saveFinance("transaction.delete", {}, created.id);
  expect(readSpend().totalSpent).toBe(12.34);
  expect(mockGet).not.toHaveBeenCalled();
  expect(queuedActions()).toHaveLength(6);
  await sync();
  expect(rows("q=Lunch")).toHaveLength(0);
  expect(readSpend().totalSpent).toBe(12.34);
});

test("receipt replay remaps dependent IDs and does not double-apply a balance change after process death", async () => {
  await sync();
  const { id } = saveFinance("transaction.create", { accountId: "cash", type: "expense", amount: 10, date: "2020-06-21" });
  saveFinance("transaction.patch", { categoryId: "food" }, id);
  const [first, second] = queuedActions();
  if (first.op.kind !== "registered") throw new Error("Missing typed change");
  const client = new QueryClient();
  mockGet.mockReset().mockRejectedValueOnce(new TypeError("Lost response")).mockResolvedValue({ id: "created", version: "version" });
  await expect(executeAction(first.op, first.queueId, client)).rejects.toThrow("Lost response");
  mockRecords.set("outbox", JSON.stringify([{ ...first, attempts: 1 }, second]));
  await expect(sync()).rejects.toThrow("Waiting for confirmation");
  expect(readSpend().totalSpent).toBe(10);
  const replacement = await executeAction(first.op, first.queueId, client);
  expect(replacement).toEqual({ tempId: id, serverId: "created" });
  expect(await executeAction(first.op, first.queueId, client)).toEqual(replacement);
  expect(rows()?.find(r => r.id === "created")?.category?.id).toBe("food");
  expect(mockGet).toHaveBeenCalledTimes(2);
  expect(mockGet.mock.calls[0][1].json).toEqual(mockGet.mock.calls[1][1].json);
  const remapped = replaceReference(second, id, "created");
  mockRecords.set("outbox", JSON.stringify([remapped]));
  expect(remapped.op).toMatchObject({ payload: { previous: first.queueId, change: { id: "created" } } });
  expect(readSpend().totalSpent).toBe(10);
  expect(localFinanceQuery(["finances-accounts"])).toMatchObject({ accounts: [{ balance: 32 }] });
});

test("tax edits are revision chained, and financial finalization is never a manual intent", async () => {
  await sync();
  const read = () => localFinanceQuery(["finances-tax-inputs", 2020]) as TaxInputs;
  await saveTaxInputs(read(), { path: "year-setup", method: "PUT", values: { residentState: "CO", filingStatus: "single" } });
  await saveTaxInputs(read(), { path: "activity", method: "POST",
    values: { entityId: "home", taxCharacter: "schedule_c", label: "Shop", grossReceipts: 120 } });
  await saveTaxInputs(read(), { path: "business-expenses", method: "PUT",
    values: { activityId: read().activities[0].id, entityId: "home", amounts: { meals: 25 }, replaceTotal: true } });
  expect(read().activities[0].profit).toBe(107.5);
  expect(queuedActions()[1].op).toMatchObject({ payload: { previous: queuedActions()[0].queueId, version: "r" } });
  expect(() => saveFinance("transaction.patch", { reconcile: true }, "old")).toThrow();
  await expect(patchFinanceTransaction("old", { reconcile: true })).rejects.toMatchObject({ status: 409 });
  expect(queuedActions()).toHaveLength(3);
});

test("offline reclassification moves a row out of Inbox without queuing review or defaults", async () => {
  await sync();
  const online = onlineManager.isOnline();
  onlineManager.setOnline(false);
  try {
    const edit = await patchFinanceTransaction("old", { categoryId: "food", learnMerchant: false }, older);
    expect(edit.item.localPending).toBe(true);
    expect(rows("inboxOnly=1&q=coffee")).toEqual([]);
    expect(rows("categoryId=food&spendOnly=1")).toMatchObject([{ id: "old" }]);
    expect(readSpend()).toMatchObject({ inboxSpent: 0, totalSpent: 12.34 });
    await expect(reviewFinanceTransaction("old", true, older)).rejects.toThrow(/Reconnect/);
    await expect(patchFinanceTransaction("old", { categoryId: "food", learnMerchant: true }, older)).rejects.toThrow(/Reconnect/);
    expect(queuedActions()).toHaveLength(1);
    expect(queuedActions()[0].op).toMatchObject({ payload: { version: "r", change: { data: { categoryId: "food" } } } });
    onlineManager.setOnline(true);
    await expect(reviewFinanceTransaction("old", false, older)).rejects.toMatchObject({ status: 409 });
    await expect(patchFinanceTransaction("old", { categoryId: "food", learnMerchant: true }, older)).rejects.toMatchObject({ status: 409 });
    expect(queuedActions()).toHaveLength(1);
  } finally {
    onlineManager.setOnline(online);
  }
});

test("a new account cannot receive an in-flight download", async () => {
  mockGet.mockImplementationOnce(async () => { mockScope = {}; return { versions: {}, stamp: "different" }; });
  await expect(sync()).rejects.toThrow("stopped");
  expect(mockRecords.size).toBe(0);
});

test("manual forms and line changes remap independently without posting to income", async () => {
  await sync();
  const year = 2020;
  const read = () => localFinanceQuery(["finances-tax-documents", year]) as FilingReview;
  const form = saveFinance("form.create", { year, entityId: "home", payerName: "Savings", formKind: "1099_int",
    requestId: "46779c71-61e4-4a5d-bbda-3ed0da92d497" });
  const lineId = "temp:line";
  const fields = { target: "activity", label: "Interest", taxCharacter: "interest", amount: 10, ssWages: null,
    medicareWages: null, proceeds: null, basis: null, term: null, date: null };
  saveFinance("form.edit", { year, action: "add", lineId, status: "accepted", fields }, form.id);
  saveFinance("form.edit", { year, action: "edit", lineId, status: "rejected" }, form.id);
  expect(read().documents[0].lines[0].status).toBe("rejected");
  expect(() => saveFinance("form.edit", { year, action: "commit" }, form.id)).toThrow();
  for (const [id, version] of [["doc", "0"], ["boxId", "1"], ["doc", "2"]]) {
    const [head, ...rest] = queuedActions();
    if (head.op.kind !== "registered") throw new Error("Expected a manual edit");
    mockGet.mockResolvedValueOnce({ id, version });
    const replacement = await executeAction(head.op, head.queueId, new QueryClient());
    mockRecords.set("outbox", JSON.stringify(replacement ? replaceReference(rest, replacement.tempId, replacement.serverId) : rest));
  }
  expect(read().documents).toMatchObject([{ id: "doc", revision: 2, lines: [{ id: "boxId", status: "rejected" }] }]);
  expect((localFinanceQuery(["finances-tax-inputs", year]) as TaxInputs).activities).toHaveLength(0);
});

test("missing parents do not crash browsing and a failed optional year does not suppress older history", async () => {
  mockGet.mockImplementation(async (path: string) => {
    if (path.includes(`tax/summary?year=${new Date().getFullYear()}`)) throw new Error("Unavailable");
    return server(path);
  });
  await expect(sync()).rejects.toThrow("Unavailable");
  expect(localFinanceQuery(["finances-tax-summary", 2020])).toEqual({ year: 2020 });
  const group = await createFinanceCategoryGroup({ name: "Temporary" });
  await createFinanceCategory({ name: "Lost parent", groupId: group.createdId });
  mockRecords.set("outbox", JSON.stringify(queuedActions().slice(1)));
  expect(readSpend().inboxSpent).toBe(12.34);
  expect(queuedActions()).toHaveLength(1);
});

test("pending bill edits recalculate monthly burn and archive without a request", async () => {
  await sync();
  mockGet.mockClear();
  const now = new Date();
  const plan = () => localFinanceQuery(["finances-plan-summary", now.getFullYear(), now.getMonth() + 1]);
  const bill = saveFinance("bill.create", { name: "Membership", categoryId: "food", amount: 60, cadence: "annual",
    nextDate: now.toISOString().slice(0, 10) });
  expect(readSpend().billsMonthlyBurn).toBe(5);
  expect(plan()).toMatchObject({ upcomingNext30Days: { count: 1, total: 60 },
    confirmedUpcoming: { upcoming: [{ title: "Membership" }], upcomingNext30Days: { count: 1, total: 60 } } });
  saveFinance("bill.patch", { amount: 90, cadence: "quarterly" }, bill.id);
  expect(readSpend().billsMonthlyBurn).toBe(30);
  expect(plan()).toMatchObject({ upcomingNext90Days: { count: 1, total: 90 } });
  saveFinance("bill.patch", { isActive: false }, bill.id);
  expect(readSpend().billsMonthlyBurn).toBe(0);
  expect(plan()).toMatchObject({ upcomingNext30Days: { count: 0, total: 0 },
    confirmedUpcoming: { upcoming: [], upcomingNext30Days: { count: 0, total: 0 } } });
  expect(mockGet).not.toHaveBeenCalled();
});

test("combined save and review sends one revisioned patch", async () => {
  await sync();
  const original = globalThis.fetch;
  const send = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ item: older }) }));
  globalThis.fetch = send as unknown as typeof fetch;
  try {
    await reviewFinanceTransaction("old", true, older, { categoryId: "food", why: "Team" });
    expect(send).toHaveBeenCalledTimes(1);
    const [, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ categoryId: "food", why: "Team", reconcile: true, expectedRevision: "r" });
    expect(queuedActions()).toHaveLength(0);
  } finally {
    globalThis.fetch = original;
  }
});
