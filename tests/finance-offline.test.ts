import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { schema, withUserDb } from "../lib/finance/db/index.ts";
import { financeChange } from "../lib/finance/manual-change.ts";
import { startFinancePostgres } from "./fixtures/finance-postgres.ts";

test("manual finance replay excludes live bank actions, credentials and finalization", () => {
  for (const [op, data] of [
    ["plaid.sync", {}], ["bank.link", { token: "token" }], ["statement.close", {}],
    ["transaction.patch", { reconcile: true }], ["transaction.patch", { reconcile: false }],
    ["profile.patch", { filingStatus: "single", residentState: "CA", ssn: "never" }],
    ["tax.edit", { year: 2026, intent: "file", values: {} }], ["run-classify", {}],
    ["tax.edit", { year: 2026, intent: "setup", values: { ssn: "never" } }],
    ["tax.edit", { year: 2026, intent: "setup", values: { returnFiledAt: "2026-01-01" } }],
    ["form.edit", { year: 2026, action: "commit" }], ["form.edit", { year: 2026, action: "reextract" }],
    ["payment.create", { amount: 1, year: 2025, date: "2025-01-01", jurisdiction: "CA", confirmed: true, transactionId: "bank" }],
  ]) assert.equal(financeChange.safeParse({ id: "id", op, data }).success, false);
});

test("private Postgres finance replay is atomic, tenant scoped and conflict checked", {
  skip: process.env.PEARL_TEST_FINANCE_PG !== "1",
}, async t => {
  const owner = await startFinancePostgres(t);
  const hooks = registerHooks({
    resolve(name, context, next) {
      const source = name === "@/lib/finance/session"
        ? `export const requirePearlSession = async r => ({user:{id:r.headers.get("test-user")}}), isPearlSession = () => true`
        : name === "next/cache" ? "export const cacheLife = () => {}, cacheTag = () => {}, revalidateTag = () => {}, revalidatePath = () => {}" : null;
      return source ? { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(source)}` } : next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const route = await import("../app/api/v1/finances/offline/route.ts");
  for (const userId of ["alice", "bob"]) await withUserDb(userId, async tx => {
    await tx.insert(schema.financeEntities).values({ id: userId, userId, name: "Me", slug: "me", taxClass: "individual" });
    await tx.insert(schema.financeAccounts).values({ id: userId, userId, name: "Cash", entityId: userId, type: "bank", source: "manual", balance: "40.00" });
    await tx.insert(schema.financeCategoryGroups).values({ id: userId, userId, name: "Daily", slug: "daily", kind: "lifestyle" });
    await tx.insert(schema.financeCategories).values({ id: userId, userId, groupId: userId, name: "Cafe", slug: "cafe" });
  });
  const url = "http://test.local/api/v1/finances/offline";
  const post = (body: object, user = "alice") => route.POST(new Request(url, {
    method: "POST", headers: { "test-user": user }, body: JSON.stringify(body),
  }));
  const get = async (query = "") => (await route.GET(new Request(url + query, { headers: { "test-user": "alice" } }))).json();
  const first = await get();
  assert.equal(first.versions["category:bob"], undefined);
  const data = { accountId: "alice", categoryId: "alice", memo: "Cafe", amount: 2.5, date: "2025-02-03", type: "expense" };
  const change = { op: "transaction.create", id: "temp:a", data };
  const create = { mutationId: "one", change };
  const [a, b] = await Promise.all([post(create), post(create)]);
  const result = await a.json();
  assert.equal(a.status, 200, JSON.stringify(result));
  assert.deepEqual(await b.json(), result);
  assert.equal((await post({ ...create, change: { ...change, data: { ...data, amount: 4 } } })).status, 409);
  assert.equal((await post(create, "bob")).status, 409);
  assert.equal((await post({ mutationId: "foreign", change: { ...change, data: { ...data, categoryId: "bob" } } })).status, 409);
  const page = await get("?history=1");
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].amount, -2.5);
  assert.equal(page.items[0].revision, result.version);
  assert.notEqual((await get()).stamp, first.stamp);
  const patch = { op: "transaction.correct", id: result.id,
    data: { memo: "Tea", date: data.date, amount: 4, type: "expense" } };
  const correction = await post({ mutationId: "two", change: patch, previous: "one" });
  assert.equal(correction.status, 200);
  assert.equal((await post({ mutationId: "three", change: patch, version: result.version })).status, 409);
  assert.equal((await owner.query("select balance from finance.accounts where id='alice'")).rows[0].balance, "36.00");
  const remove = { mutationId: "four", previous: "two", change: { op: "transaction.delete", id: result.id, data: {} } };
  assert.equal((await post(remove)).status, 200);
  assert.equal((await post(remove)).status, 200);
  assert.equal((await get("?history=1")).items.length, 0);
  assert.equal((await owner.query("select balance from finance.accounts where id='alice'")).rows[0].balance, "40.00");
  const rename = { mutationId: "rename", version: first.versions["category:alice"],
    change: { op: "category.patch", id: "alice", data: { name: "Lunch" } } };
  assert.equal((await post(rename)).status, 200);
  assert.equal((await post({ ...rename, mutationId: "stale" })).status, 409);
  assert.equal((await owner.query("select count(*)::int as n from finance.offline_receipts")).rows[0].n, 4);
  const form = await post({ mutationId: "form", change: { op: "form.create", id: "temp:doc", data: {
    year: 2025, requestId: crypto.randomUUID(), formKind: "1099_int", entityId: "alice", payerName: "Savings",
  } } });
  const doc = await form.json();
  assert.equal(form.status, 200, JSON.stringify(doc));
  const addBox = { mutationId: "box", previous: "form", change: { op: "form.edit", id: doc.id, data: {
    action: "add", year: 2025, lineId: "temp:box", status: "accepted", fields: {
      target: "activity", label: "Interest", taxCharacter: "interest", amount: 100, ssWages: null,
      medicareWages: null, proceeds: null, basis: null, term: null, date: null,
    },
  } } };
  const box = await post(addBox);
  const line = await box.json();
  assert.equal(box.status, 200, JSON.stringify(line));
  assert.notEqual(line.id, doc.id);
  assert.deepEqual(await (await post(addBox)).json(), line);
  const reject = { op: "form.edit", id: doc.id, data: { action: "edit", year: 2025, lineId: line.id, status: "rejected" } };
  assert.equal((await post({ mutationId: "old", version: doc.version, change: reject })).status, 409);
  assert.equal((await post({ mutationId: "reject", previous: "box", change: reject })).status, 200);
  assert.deepEqual((await owner.query("select status from finance.tax_document_lines")).rows, [{ status: "rejected" }]);
  const { readInputs } = await import("../app/api/v1/tax/year-setup/inputs.ts");
  const year = 2025;
  const before = await withUserDb("alice", () => readInputs(year));
  const setup = { op: "tax.edit", id: String(year), data: { year, intent: "setup",
    values: { residentState: "CO", filingStatus: "single" } } };
  const setupResponse = await post({ mutationId: "setup", version: before.revision, change: setup });
  assert.equal(setupResponse.status, 200, await setupResponse.text());
  const income = { mutationId: "income", previous: "setup", change: { op: "tax.edit", id: "temp:shop", data: {
    year, intent: "income", values: { entityId: "alice", taxCharacter: "schedule_c", label: "Shop", grossReceipts: 100 },
  } } };
  const activity = await (await post(income)).json();
  assert.ok(activity.id && activity.id !== "temp:shop", JSON.stringify(activity));
  assert.deepEqual(await (await post(income)).json(), activity);
  assert.equal((await post({ mutationId: "staleSetup", version: before.revision, change: setup })).status, 409);
  const edited = await withUserDb("alice", () => readInputs(year));
  assert.equal(edited.activities.length, 1);
  assert.equal(edited.revision, activity.version);
  // The cursor must include the tie breaker even with more than two pages
  // of transactions posted at precisely the same instant.
  await withUserDb("alice", tx => tx.insert(schema.financeTransactions).values(
    Array.from({ length: 203 }, (_, i) => ({
      id: `row-${i}`, userId: "alice", accountId: "alice", entityId: "alice",
      amount: "-1.00", date: new Date(data.date), type: "expense",
    })),
  ));
  const p1 = await get("?history=1");
  const p2 = await get(`?history=1&cursor=${encodeURIComponent(p1.nextCursor)}`);
  const p3 = await get(`?history=1&cursor=${encodeURIComponent(p2.nextCursor)}`);
  assert.deepEqual([p1.items.length, p2.items.length, p3.items.length, p3.nextCursor], [100, 100, 3, null]);
  assert.equal(new Set([p1, p2, p3].flatMap(p => p.items.map((r: { id: string }) => r.id))).size, 203);
});
