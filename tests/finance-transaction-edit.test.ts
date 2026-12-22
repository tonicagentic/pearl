import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { patchTransaction, refreshRegister, RegisterConflict } from "../components/finances/api.ts";
import { patchRegisterRows, stillInRegister } from "../lib/finance/transaction-edit.ts";

const meal = { id: "meal", type: "expense", category: {
  id: "cafe", slug: "cafe", groupKind: "lifestyle", groupId: "g", groupName: "Dining",
} };

test("reclassification removes only nonmatching rows and keeps order and balances", () => {
  const rows = [{ ...meal, id: "first" }, { ...meal, balanceAfter: 5 }, { ...meal, id: "last" }];
  const changed = { ...meal, category: { ...meal.category, id: "bakery" } };
  assert.deepEqual(patchRegisterRows(rows, changed, new URLSearchParams("categoryId=cafe")), [rows[0], rows[2]]);
  assert.deepEqual(patchRegisterRows(rows, changed, new URLSearchParams("groupId=g&spendOnly=1")),
    [rows[0], { ...changed, balanceAfter: 5 }, rows[2]]);
  for (const key of ["groupName=Other", "groupName=Inbox", "groupId=other", "inboxOnly=1"]) {
    assert.equal(stillInRegister(changed, new URLSearchParams(key)), false);
  }
  for (const row of [
    { ...meal, counterpartyAccount: { id: "bank" } }, { ...meal, transferPairId: "pair" },
    { ...meal, type: "transfer" }, { ...meal, type: "tax_payment" },
    { ...meal, category: { ...meal.category, slug: "credit-card-payments" } },
    { ...meal, category: { ...meal.category, groupSlug: "taxes" } },
  ]) {
    assert.equal(stillInRegister(row, new URLSearchParams("spendOnly=1")), false);
    assert.equal(stillInRegister(row, new URLSearchParams("accountId=cash")), true);
  }
  const inbox = new URLSearchParams("spendOnly=1&inboxOnly=1");
  assert.equal(stillInRegister({ ...meal, category: null }, inbox), true);
  assert.equal(stillInRegister({ ...meal, category: null, type: "income" }, inbox), false);
});

test("refresh retains the loaded window and scope using new cursors", async t => {
  const cursor = "date|id+&";
  t.mock.method(globalThis, "fetch", async (path: string) => {
    const params = new URL(path, "https://test.invalid").searchParams;
    const next = params.has("cursor");
    assert.equal(params.get("categoryId"), "a+b");
    assert.equal(params.get("limit"), next ? "50" : "100");
    assert.equal(params.get("includeMeta"), next ? "0" : "1");
    if (next) assert.equal(params.get("cursor"), cursor);
    return Response.json({
      items: Array.from({ length: next ? 50 : 100 }, (_, i) => ({ id: `${next ? i + 100 : i}` })),
      hasMore: true, nextCursor: next ? "new-end" : cursor,
    });
  });
  const result = await refreshRegister(new URLSearchParams({ categoryId: "a+b" }), 150, new AbortController().signal);
  assert.equal(result.items.length, 150);
  assert.equal(result.items.at(-1)?.id, "149");
  assert.equal(result.nextCursor, "new-end");
});

test("a stale register edit preserves the conflict and never requests learning by default", async t => {
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    assert.deepEqual(JSON.parse(String(init.body)), { categoryId: "cafe", expectedRevision: "before" });
    return Response.json({ error: "Reopen the newer entry." }, { status: 409 });
  });
  await assert.rejects(patchTransaction("meal", { categoryId: "cafe", expectedRevision: "before" }),
    (error: unknown) => error instanceof RegisterConflict && error.message === "Reopen the newer entry.");
});

test("private register PATCH checks the locked revision before review or merchant learning", {
  skip: process.env.PEARL_TEST_FINANCE_PG !== "1",
}, async t => {
  const { startFinancePostgres } = await import("./fixtures/finance-postgres.ts");
  const { schema, withUserDb } = await import("../lib/finance/db/index.ts");
  const owner = await startFinancePostgres(t);
  const hooks = registerHooks({
    resolve(name, context, next) {
      const source = name === "@/lib/finance/session"
        ? `export const requirePearlSession = async () => ({user:{id:"test"}}), isPearlSession = () => true`
        : name === "next/cache" ? "export const cacheLife = () => {}, cacheTag = () => {}, revalidateTag = () => {}, revalidatePath = () => {}" : null;
      return source ? { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(source)}` } : next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const { PATCH } = await import("../app/api/v1/transactions/[id]/route.ts");
  const { buildTransactionsPayload } = await import("../lib/finance/api-v1.ts");
  const userId = "test";
  await withUserDb(userId, async tx => {
    await tx.insert(schema.financeEntities).values({ id: "me", userId, name: "Me", slug: "me", taxClass: "individual" });
    await tx.insert(schema.financeAccounts).values({ id: "cash", userId, name: "Cash", entityId: "me", type: "bank" });
    await tx.insert(schema.financeCategoryGroups).values({ id: "g", userId, name: "Daily", slug: "daily", kind: "lifestyle" });
    await tx.insert(schema.financeCategories).values(["cafe", "food", "shop"].map(id => ({ id, userId, groupId: "g", name: id, slug: id })));
    await tx.insert(schema.financeMerchants).values({ userId, id: "vendor", name: "Example Cafe", defaultCategoryId: "shop" });
    await tx.insert(schema.financeTransactions).values({
      id: "meal", userId, accountId: "cash", entityId: "me", date: new Date("2026-03-01"), amount: "-4.00",
      memo: "Example Cafe", type: "expense", merchantId: "vendor",
    });
  });
  const patch = (body: object) => PATCH(new Request("http://test.local/api/v1/transactions/meal",
    { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "meal" }) });
  const before = (await withUserDb(userId, () => buildTransactionsPayload())).items[0].revision;
  const edited = await patch({ expectedRevision: before, categoryId: "cafe" });
  const { item, error } = await edited.json();
  assert.equal(edited.status, 200, error);
  assert.notEqual(item.revision, before);
  assert.equal((await patch({ expectedRevision: before, categoryId: "food", learnMerchant: true })).status, 409);
  assert.equal((await patch({ expectedRevision: before, reconcile: true })).status, 409);
  assert.equal((await patch({ reconcile: true })).status, 409);
  const defaults = async () => (await owner.query("select default_category_id from finance.merchants")).rows;
  const memory = async () => (await owner.query("select category_id from finance.agent_category_memory")).rows;
  assert.deepEqual(await defaults(), [{ default_category_id: "shop" }]);
  assert.deepEqual(await memory(), []);
  const learned = await patch({ expectedRevision: item.revision, categoryId: "food", learnMerchant: true });
  assert.equal(learned.status, 200, await learned.text());
  assert.deepEqual(await defaults(), [{ default_category_id: "food" }]);
  assert.deepEqual(await memory(), [{ category_id: "food" }]);
});
