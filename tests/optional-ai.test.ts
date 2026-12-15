import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, test } from "node:test";
import { withUserDb } from "../lib/finance/db/index.ts";
import { startFinancePostgres } from "./fixtures/finance-postgres.ts";

// Keep the real server entry points, cache decisions and finance transactions.
// Stub only external calls and the chat/goal query results.
const oldVercel = process.env.VERCEL;
process.env.VERCEL = "1";
const stubs: Record<string, string> = {
  "@/lib/billing/accounts": `
    export async function getBillingAccess(id) {
      if (id === "outage") throw new Error("billing unavailable");
      if (id === "allowed") return { allowed: true, reason: null };
      return { allowed: false, reason: id === "trial" ? "trial_cap_reached" : "cap_reached" };
    }`,
  "next/cache": `export const lifetimes = [], cacheLife = p => lifetimes.push(p), cacheTag = () => {}`,
  "@ai-sdk/gateway": `export const gateway = Object.assign(() => "model", { tools: { exaSearch: () => ({}) } })`,
  ai: `
    export const calls = [], Output = { object: () => ({}) }, stepCountIs = () => true;
    export async function generateText(opts) {
      calls.push(opts);
      return { text: "Launch Schedule", output: {
        overview: "Generated overview", prompts: [{ title: "Plan", prompt: "Plan my day" }],
        suggestions: [], estimatedValue: 12345, valueSource: "Example"
      }};
    }`,
  "@/lib/db/client": `
    export const db = {
      select() { return this }, from() { return this }, where() { return this },
      async limit() { return [{ title: "New chat" }] }
    }`,
  "@/lib/db/queries": `
    export const listChatsPageByUser = async () => ({ items: [{ title: "Launch" }] });
    export const updateChatTitleForUser = async (_, userId, title) => ({ title })`,
  "@/lib/db/issues": `export const listOpenIssues = async () => []`,
  "@/lib/memory/profile-document": `
    export class MemoryUnavailableError extends Error {}
    export const listProfileMemory = async () => ({ entries: [] })`,
  "@/lib/db/project-goals": `export const getGoal = async () => ({ title: "Launch", progressStatus: "behind" })`,
  "@/lib/db/project-updates": `export const listGoalUpdates = async () => [{ body: "Waiting on   artwork", createdAt: "2026-01-02" }]`,
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (!Object.hasOwn(stubs, name)) return next(name, context);
    return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[name])}` };
  },
});
after(() => {
  hooks.deregister();
  if (oldVercel === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = oldVercel;
});

test("cached enrichment and title upgrades check current access before generation", async () => {
  const { calls } = await import("ai");
  const { lifetimes } = await import("next/cache");
  const { getGoalStatusSummary } = await import("../lib/goals/status-summary.ts");
  const { getSuggestedPromptsForUser } = await import("../lib/chat/suggested-prompts-server.ts");
  const { maybeUpgradeChatTitle } = await import("../lib/chat/generate-title.ts");
  const prompts = (userId: string) =>
    getSuggestedPromptsForUser({ userId, authMode: "email", storageMode: "database" });
  const upgrade = (userId: string) =>
    maybeUpgradeChatTitle({ userId, chatId: "chat", firstUserText: "When can we launch?" });

  for (const userId of ["paid-cap", "trial", "outage"]) {
    assert.deepEqual(await getGoalStatusSummary(userId, "goal"), {
      progressStatus: "behind", overview: "Latest update: Waiting on artwork",
    });
    assert.deepEqual(await prompts(userId), []);
    assert.equal(await upgrade(userId), undefined);
    assert.equal(calls.length, 0);
    assert.deepEqual(lifetimes.splice(0), ["seconds", "seconds"]);
  }
  assert.equal((await getGoalStatusSummary("allowed", "goal"))?.overview, "Generated overview");
  assert.deepEqual(await prompts("allowed"), [{ title: "Plan", prompt: "Plan my day" }]);
  assert.equal(await upgrade("allowed"), "Launch Schedule");
  assert.equal(calls.length, 3);
  assert.deepEqual(lifetimes, ["hours", "hours"]);
});

test("capped finance users keep asset sync, stored values, uploads and manual edits", {
  skip: process.env.PEARL_TEST_FINANCE_PG !== "1",
}, async (t) => {
  const owner = await startFinancePostgres(t);
  const { calls } = await import("ai");
  const before = calls.length;
  const { suggestCategoriesWithLlm } = await import("../lib/finance/merchant-llm.ts");
  const { estimateHomeValue } = await import("../lib/finance/exa-estimates.ts");
  const { refreshAllOwnedAssetValues, syncAllOwnedAssets } = await import("../lib/finance/owned-assets.ts");
  const { createTaxDocumentFromUpload, runTaxDocumentExtract } = await import("../lib/finance/tax/document-ingest.ts");
  const { reviewDocument } = await import("../lib/finance/tax/document-service.ts");
  await owner.query(`
    insert into finance.entities(id,user_id,name,slug,tax_class) values ('me','trial','Me','me','individual');
    insert into finance.homes(id,user_id,name,slug,city,occupancy,estimated_value)
      values ('h','trial','Home','home','Denver','own',123000);
    insert into finance.vehicles(id,user_id,name,slug,year,make,model)
      values ('v','trial','Car','car',2020,'Honda','Civic');
  `);
  const merchants = { items: [{ key: "a", sampleMemo: "A" }], categories: [{ slug: "food", name: "Food" }] };
  const year = 2025;
  const { id } = await withUserDb("trial", async () => {
    assert.equal((await suggestCategoriesWithLlm(merchants)).ok, false);
    await syncAllOwnedAssets();
    assert.deepEqual(await refreshAllOwnedAssetValues(), { skipped: 2, refreshed: 0, failed: [] });
    return createTaxDocumentFromUpload({
      year, entityId: "me", formKind: "1099_int", file: new File(["%PDF-test"], "test.pdf"),
    }, async () => ({ blobUrl: "private:stored" }));
  });
  assert.deepEqual((await owner.query("select value::int from finance.assets order by value")).rows,
    [{ value: 0 }, { value: 123000 }]);
  let extractions = 0;
  const extract = async () => { extractions++; throw new Error("must not extract"); };
  await runTaxDocumentExtract("trial", id, year, 0, false, extract);
  await withUserDb("trial", () => reviewDocument(id, {
    year, revision: 1, label: "Interest", target: "activity", taxCharacter: "interest", amount: 50,
  }, "add"));
  await assert.rejects(runTaxDocumentExtract("trial", id, year, 2, true, extract), /manually/);
  assert.equal(extractions, 0);
  assert.deepEqual((await owner.query("select revision, status from finance.tax_documents")).rows,
    [{ revision: 2, status: "ready" }]);
  assert.equal((await owner.query("select amount::int from finance.tax_document_lines")).rows[0].amount, 50);
  assert.equal(calls.length, before);
  assert.equal((await withUserDb("allowed", () => suggestCategoriesWithLlm(merchants))).ok, true);
  assert.deepEqual(await withUserDb("allowed", () => estimateHomeValue({ city: "Denver" })),
    { estimatedValue: 12345, valueSource: "Example" });
  assert.equal(calls.length, before + 2);
});
