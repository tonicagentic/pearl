import assert from "node:assert/strict";
import { test } from "node:test";

import { changeFacts, type FactState } from "../lib/memory/facts.ts";
import { importKey, runImport, startImport } from "../lib/memory/import-batch.ts";
import { readCitationGroups } from "../lib/memory/import-citations.ts";
import { approvedItems, CHUNK_SIZE, reviewRow, type ImportItem } from "../lib/memory/import-review.ts";
import type { ProfileFormInput } from "../lib/profile/validation.ts";

// Synthetic conversation shards only. Deliberately include transcript, account
// and citation lookalikes outside the allowed metadata envelope.
function file(...citations: unknown[]) {
  return new Blob([JSON.stringify([{
    account: { name: "not a memory" },
    mapping: {
      a: { message: {
        content: { conversation_context_citation_metadata: [{ type: "general_memory", text: "message" }] },
        metadata: {
          content_references: [{ type: "memory", text: "chat" }],
          conversation_context_citation_metadata: { citations },
        },
      } },
    },
  }])]);
}

test("December schema: 54 saved citations, 249 general citations and no history imports", async () => {
  const variants = [1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 4, 5];
  const saved = variants.flatMap((n, id) => Array.from({ length: n }, (_, i) => ({
    memory_id: String(id), snippet: `Saved ${id} variant ${i}`, conversation_context_type: "user_memory",
  })));
  const citations = [
    ...Array.from({ length: 54 }, (_, i) => saved[i % saved.length]),
    ...Array.from({ length: 249 }, (_, i) => ({ snippet: `General ${i % 168}`, conversation_context_type: "general_memory" })),
    { snippet: "Not a memory", conversation_context_type: "past_conversation" },
    { snippet: "Not a memory", category: "memory" },
  ].map(citation => ({ deleted: false, citation: { type: "conversation_context_citation", ...citation } }));
  const groups = await readCitationGroups([new Blob([JSON.stringify([{
    mapping: { turn: { message: { metadata: {
      conversation_context_citation_metadata: [...citations, { deleted: true, citation: {
        conversation_context_type: "user_memory", memory_id: "removed", snippet: "deleted",
      } }],
    } } } },
  }])])]);
  assert.deepEqual(groups.filter(g => g.kind === "user_memory").map(g => g.variants.length), variants);
  assert.equal(groups.filter(g => g.kind === "general_memory").length, 168);
});

test("local citation groups span shards, collapse variants and exclude history", async () => {
  const groups = await readCitationGroups([
    file(
      { type: "user_memory", memory_id: "a", snippet: "Enjoys tea" },
      { type: "user_memory", snippet: "Missing ID" },
      { type: "general_memory", snippet: "Likes coffee" },
      { type: "past_conversation", text: "past chat" },
      { type: "memory", text: "chat" },
    ),
    file(
      { source: "user_memory", memory_id: "a", snippet: "Enjoys tea" },
      { source: { type: "user_memory", id: "a" }, snippet: "Enjoys green tea" },
      { source_type: "user_memory", memory_id: "b", snippet: "Enjoys tea" },
      { type: "general_memory", text: "Likes coffee" },
    ),
  ]);
  assert.deepEqual(groups, [
    { kind: "user_memory", variants: ["Enjoys tea", "Enjoys green tea"] },
    { kind: "general_memory", variants: ["Likes coffee"] },
    { kind: "user_memory", variants: ["Enjoys tea"] },
  ]);
  await assert.rejects(readCitationGroups([new Blob(["{}"])]));
  await assert.rejects(readCitationGroups([file(), new Blob(["["])]));
});

test("nothing selected by default; only edited approvals and exact Profile diffs leave review", async () => {
  const groups = await readCitationGroups([file(
    { type: "user_memory", id: "synthetic", text: "The user's name is Morgan." },
    { type: "general_memory", text: "User lives in Example City." },
    { type: "general_memory", text: "My birthday is May 4." },
    { type: "general_memory", text: "Rejected snippet" },
    { type: "general_memory", text: "Unedited original" },
  )]);
  const rows = groups.map(reviewRow);
  const profile = { displayName: "Previous", gender: "unchanged" };
  assert.deepEqual(approvedItems(rows, profile), []);
  assert.deepEqual(rows.map((r) => r.field), ["displayName", "primaryResidence", "birthdate", null, null]);
  rows[0].approved = true;
  rows[4] = { ...rows[4], text: "  Prefers  tea ", approved: true, pinned: true };
  assert.deepEqual(approvedItems(rows, profile), [
    { type: "profile", field: "displayName", before: "Previous", after: "Morgan", approved: true },
    { type: "memory", text: "Prefers tea", pinned: true },
  ]);
  rows[2].approved = true;
  assert.throws(() => approvedItems(rows, profile));
  rows[2].text = "2001-02-29";
  assert.throws(() => approvedItems(rows, profile));
  rows[2].text = "2000-02-29";
  assert.equal(approvedItems(rows, profile).length, 3);
  assert.throws(() => approvedItems([...rows, rows[0]], profile));
});

const key = importKey("synthetic", "A");
const tea = { type: "memory", text: "Prefers tea", pinned: true } as const;
const name = {
  type: "profile", field: "displayName", before: null, after: "Morgan", approved: true,
} as const;

function fake() {
  let state: FactState = {
    entries: [], lastAllocatedIndex: -1, historyEnabled: true, historySince: null, excludedChats: [],
  };
  let profile: ProfileFormInput = { gender: "unchanged" };
  const store: Parameters<typeof runImport>[2] = {
    profile: async () => profile,
    patch: async (input, expected) => {
      for (const field of Object.keys(input) as (keyof ProfileFormInput)[]) {
        assert.equal(expected[field], profile[field] ?? null);
      }
      profile = { ...profile, ...input };
      return profile;
    },
    list: async () => state,
    mutate: async (op) => {
      if (op.type === "remove") {
        assert.ok(op.expectedSource?.startsWith("import:"));
        assert.ok(op.expectedRevision);
      }
      const result = changeFacts(state, op);
      state = result.state;
      return { entries: state.entries, entry: result.entry };
    },
  };
  return {
    store,
    state: () => state,
    edit: (op: Parameters<typeof changeFacts>[1]) => { state = changeFacts(state, op).state; },
    apply: (items: ImportItem[], receipt = startImport(key)) => runImport({ op: "apply", receipt, items }, key, store),
    undo: (receipt: string) => runImport({ op: "undo", receipt }, key, store),
  };
}

test("undo restores only changes owned by the batch; duplicates, retries and later additions survive", async () => {
  const db = fake();
  db.edit({ type: "add", text: "Prefers short emails" });
  const original = startImport(key);
  const items = [tea, name, { ...tea, text: "User prefers brief emails." }];
  const first = await db.apply(items, original);
  assert.equal(first.count, 2);
  assert.equal(first.skipped, 1);
  assert.ok(!first.receipt.includes("Morgan"));
  const entries = db.state().entries;
  assert.equal(entries[0].pinned, false);
  assert.equal(entries[1].pinned, true);
  assert.match(entries[1].source!, /^import:/);
  const again = await db.apply(items, first.receipt);
  assert.equal(again.count, 2);
  assert.equal(db.state().entries.length, 2);
  db.edit({ type: "add", text: "Likes coffee" });
  assert.equal((await db.undo(again.receipt)).count, 0);
  assert.deepEqual(db.state().entries.map((e) => e.text), ["Prefers short emails", "Likes coffee"]);
  assert.deepEqual(await db.store.profile(), { displayName: null, gender: "unchanged" });
  assert.equal((await db.undo(again.receipt)).skipped, 2);
});

test("stale Profile approvals and undo never overwrite intervening Settings or memory edits", async () => {
  const db = fake();
  const items = [tea, name, { ...tea, text: "Uses metric units" }];
  const first = await db.apply(items);
  await db.store.patch({ displayName: "Updated" }, { displayName: "Morgan" });
  db.edit({ type: "pin", index: 0, pinned: false });
  db.edit({ type: "update", index: 1, text: "Uses imperial units" });
  assert.equal((await db.apply([name])).count, 0);
  const retry = await db.apply(items, first.receipt);
  assert.equal(retry.skipped, 3);
  assert.equal(db.state().entries.length, 2);
  const undo = await db.undo(retry.receipt);
  assert.equal(undo.skipped, 3);
  assert.equal((await db.store.profile())?.displayName, "Updated");
  assert.equal(db.state().entries[0].pinned, false);
  assert.equal(db.state().entries[1].text, "Uses imperial units");
});

test("partial failure returns a receipt, retry resumes, lost add responses are deduplicated", async () => {
  const db = fake();
  const patch = db.store.patch;
  db.store.patch = async () => { throw new Error("unavailable"); };
  const original = startImport(key);
  const partial = await db.apply([tea, name], original);
  assert.equal(partial.failed, true);
  assert.equal(partial.processed, 1);
  assert.equal(partial.count, 1);
  assert.equal((await db.apply([tea], original)).count, 1);
  db.store.patch = patch;
  const done = await db.apply([name], partial.receipt);
  assert.equal(done.count, 2);
  assert.equal(db.state().entries.length, 1);
  await db.undo(done.receipt);
  assert.equal(db.state().entries.length, 0);
});

test("chunked import and undo scale beyond the prompt budget; no undo across batches", async () => {
  const db = fake();
  const saved = Array.from({ length: 16 }, (_, i) => ({
    type: "user_memory", memory_id: `saved-${i}`, snippet: `Prefers example ${i}. ${"a".repeat(800)}`,
  }));
  const general = Array.from({ length: 168 }, (_, i) => ({
    type: "general_memory", snippet: `Collects sample ${i}. ${"b".repeat(800)}`,
  }));
  const groups = await readCitationGroups([file(...saved), file(...saved, ...general)]);
  const rows = groups.map(reviewRow);
  assert.equal(rows.length, 184);
  assert.ok(rows.reduce((sum, row) => sum + row.text.length, 0) >= 141_600);
  const items = approvedItems(rows.map((row) => ({ ...row, approved: true })), {});
  let receipt = startImport(key);
  while (items.length) {
    const result = await db.apply(items.splice(0, CHUNK_SIZE), receipt);
    assert.ok(!result.failed);
    receipt = result.receipt;
  }
  const other = await db.apply([tea]);
  assert.equal(db.state().entries.length, 185);
  for (let i = 0; i < Math.ceil(rows.length / CHUNK_SIZE); i++) {
    const result = await db.undo(receipt);
    assert.ok(!result.failed);
    receipt = result.receipt;
  }
  assert.deepEqual(db.state().entries.map((e) => e.text), [tea.text]);
  assert.equal((await db.undo(other.receipt)).count, 0);
});

test("a race between listing and deleting cannot remove a later revision", async () => {
  const db = fake();
  const batch = await db.apply([tea]);
  const mutate = db.store.mutate;
  db.store.mutate = async (op) => {
    db.edit({ type: "pin", index: 0, pinned: false });
    return mutate(op);
  };
  const first = await db.undo(batch.receipt);
  assert.equal(first.failed, true);
  assert.equal(first.count, 1);
  assert.equal((await db.undo(first.receipt)).skipped, 1);
  assert.equal(db.state().entries[0].pinned, false);
});

test("reject invalid approvals, secrets, foreign or forged receipts and extra fields before writes", async () => {
  const db = fake();
  const receipt = startImport(key);
  for (const bad of [
    { ...name, approved: false }, { ...name, field: "email" },
    { ...tea, text: "My name is Morgan" }, { ...tea, text: "My password is synthetic" },
    { ...tea, transcript: "no" }, { ...name, after: "" }, { ...name, before: undefined },
  ]) {
    await assert.rejects(runImport({ op: "apply", receipt, items: [tea, bad] }, key, db.store));
  }
  await assert.rejects(db.apply(Array(CHUNK_SIZE + 1).fill(tea)));
  await assert.rejects(db.undo(JSON.stringify({ id: "forged", changes: [name] })));
  await assert.rejects(db.apply([tea], startImport(importKey("synthetic", "B"))));
  assert.equal(db.state().entries.length, 0);
  assert.equal((await db.store.profile())?.displayName, undefined);
});
