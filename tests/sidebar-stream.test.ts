import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createSidebarReader } from "../lib/chat/sidebar-cache.ts";
import { CHAT_WORKING_STALE_MS } from "../lib/chat/events.ts";
import type { ChatListPage } from "../lib/chat/types.ts";
import { chatPostgres } from "./fixtures/chat-postgres.ts";

const page = (id: string, title = id): ChatListPage => ({
  items: [{
    id, title, updatedAt: "2026-01-01T00:00:00.000Z",
    waitingForInput: false, presence: "idle", isAutomation: false,
  }],
  nextCursor: null,
});

test("coalesces reads by account and reuses a snapshot only until it changes", async () => {
  let time = 0;
  let seq = "0";
  let chatSeq = "0";
  let automationChatIds: string[] = [];
  let title = "initial";
  let refreshAt = 50;
  let checks = 0;
  const loaded: string[] = [];
  const read = createSidebarReader({
    now: () => time,
    async readRevision(user, previous) {
      checks += 1;
      if (previous) assert.deepEqual(previous.chatIds, [user]);
      return { seq, chatChanged: previous == null || previous.seq < chatSeq, automationChatIds };
    },
    async readPage(user) {
      loaded.push(user);
      return { page: page(user, title), refreshAt };
    },
  });

  const first = read("one");
  assert.equal(first, read("one"));
  const [initial, other] = await Promise.all([first, read("two")]);
  assert.equal(other.page.items[0]?.id, "two");
  assert.equal(checks, 2);
  assert.deepEqual(loaded, ["one", "two"]);
  assert.equal(await read("one"), initial);

  seq = "1"; // Project-only write.
  const project = await read("one");
  assert.equal(project.revision, "1");
  assert.equal(project.digest, initial.digest);
  assert.equal(loaded.length, 2);

  automationChatIds = ["one"];
  const automated = await read("one");
  assert.equal(automated.page.items[0]?.isAutomation, true);
  assert.notEqual(automated.digest, initial.digest);
  assert.equal((await read("two")).page.items[0]?.isAutomation, false);
  assert.equal(loaded.length, 2);

  time = 49;
  assert.equal(await read("one"), automated);
  time = 50;
  refreshAt = Infinity;
  assert.equal((await read("one")).revision, "1");
  assert.equal(loaded.length, 3);

  seq = chatSeq = "2";
  title = "after write";
  assert.equal((await read("one")).page.items[0]?.title, title);
  assert.equal(loaded.length, 4);
});

test("legacy fallback is brief, releases errors, and recovers when the journal appears", async () => {
  let time = 0;
  let mode: "missing" | "error" | "ready" = "missing";
  let fail = true;
  let loads = 0;
  const read = createSidebarReader({
    now: () => time,
    fallbackMs: 100,
    async readRevision() {
      if (mode === "error") throw Error("revision query failed");
      return mode === "missing" ? null : { seq: "0", chatChanged: true, automationChatIds: [] };
    },
    async readPage() {
      if (fail) throw Error("page query failed");
      return { page: page("chat", `title ${++loads}`), refreshAt: Infinity };
    },
  });
  await assert.rejects(read("account"), /page query failed/);
  fail = false;
  const initial = await read("account");
  assert.equal(initial.revision, null);
  mode = "error";
  time = 99;
  assert.equal(await read("account"), initial);
  time = 100;
  assert.equal((await read("account")).page.items[0]?.title, "title 2");
  mode = "ready";
  assert.equal((await read("account")).revision, "0");
  assert.equal(loads, 3);
});

test("retains a bounded LRU and does not keep oversized pages", async () => {
  const loaded: string[] = [];
  const read = createSidebarReader({
    maxAccounts: 2,
    maxPageBytes: 512,
    async readRevision(_user, previous) {
      return { seq: "0", chatChanged: !previous, automationChatIds: [] };
    },
    async readPage(user) {
      loaded.push(user);
      return { page: page(user, user === "large" ? "x".repeat(1024) : user), refreshAt: Infinity };
    },
  });
  for (const id of ["one", "two", "one", "three", "one", "two", "large", "large"]) await read(id);
  assert.deepEqual(loaded, ["one", "two", "three", "two", "large", "large"]);
});

test("compact sidebar matches chat presence, preview, paging, and badge on Postgres", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async (t) => {
  const pool = await chatPostgres(t);
  const migrations = new URL("../lib/db/migrations/", import.meta.url);
  const journal = JSON.parse(readFileSync(new URL("meta/_journal.json", migrations), "utf8")) as
    { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    // Historical duplicate migration.
    if (tag !== "0035_even_hellfire_club") {
      await pool.query(readFileSync(new URL(`${tag}.sql`, migrations), "utf8"));
    }
    if (tag === "0115_desktop_replica_journal") break;
  }
  const { countWaitingChatsForUser, listChatsPageByUser, listSidebarChatsForUser } =
    await import("../lib/db/queries.ts");
  const { readSidebarRevision } = await import("../lib/chat/sidebar-revision.ts");
  const recent = new Date(Date.now() - 3_000);
  await pool.query(`
    INSERT INTO "user"(id, name, email) VALUES ('owner','Owner','owner@test'), ('other','Other','other@test');
    INSERT INTO chat(id, user_id, updated_at) VALUES
      ('active', 'owner', '2030-01-03'), ('waiting', 'owner', '2030-01-02'),
      ('unread', 'owner', '2030-01-01'), ('foreign', 'other', '2030-01-01');
    INSERT INTO chat(id, user_id, updated_at)
      SELECT 'old-' || i, 'owner', '2020-01-01' FROM generate_series(1, 21) i;
    INSERT INTO chat(id, user_id, automation_hidden) VALUES ('hidden', 'owner', true);
  `);
  const insert = (chat: string, index: number, type: string, data: object, at?: string) =>
    pool.query(`INSERT INTO chat_event(id, chat_id, event_index, event, created_at)
      VALUES ($1, $2, $3, $4, $5)`, [
      `${chat}-${index}`, chat, index, JSON.stringify({ type, data, meta: { at } }), recent.toISOString(),
    ]);
  await insert("active", -1, "turn.started", {}, "bad timestamp");
  await insert("active", 0, "delivery.consumed", {
    parts: [{ type: "file", text: "private metadata" }, { type: "text", text: " **One** " },
      { type: "text", text: " [Two](https://example.test) " }],
  });
  await insert("active", 1, "content.completed", { kind: "reasoning", value: "private reasoning" });
  await insert("waiting", -1, "interaction.opened", {
    interactionId: "sign-in", request: { kind: "sign-in", title: "Connect", details: "private challenge" },
  });
  await insert("unread", 0, "content.completed", { value: { opaque: true }, fallbackText: "Legacy text" });
  await insert("unread", 1, "turn.settled", {});
  await insert("hidden", 0, "interaction.opened", { interactionId: "hidden", request: { kind: "question" } });

  const before = await listSidebarChatsForUser("owner", Date.now());
  assert.deepEqual(before.page, await listChatsPageByUser("owner"));
  assert.ok(before.page.nextCursor);
  assert.deepEqual(before.page.items.slice(0, 3).map((row) => [row.presence, row.lastMessagePreview]),
    [["working", "One Two"], ["waiting", "Connect"], ["unread", "Legacy text"]]);
  assert.equal(await countWaitingChatsForUser("owner"), 1);
  assert.equal(before.refreshAt, recent.getTime() + CHAT_WORKING_STALE_MS + 1);
  assert.equal((await listSidebarChatsForUser("owner", before.refreshAt - 1)).page.items[0]?.presence, "working");
  assert.equal((await listSidebarChatsForUser("owner", before.refreshAt)).page.items[0]?.presence, "idle");

  let pageReads = 0;
  const read = createSidebarReader({
    readRevision: readSidebarRevision,
    readPage(user, now) {
      pageReads += 1;
      return listSidebarChatsForUser(user, now);
    },
  });
  const initial = await read("owner");
  assert.ok(initial.revision);
  assert.equal(await read("owner"), initial);
  await pool.query(`
    SELECT pearl_desktop_touch('owner', 'project', 'project-key');
    UPDATE chat SET title = 'not yours' WHERE id = 'foreign';
  `);
  const project = await read("owner");
  assert.notEqual(project.revision, initial.revision);
  assert.equal(project.digest, initial.digest);
  await pool.query(`
    INSERT INTO feed_action_card(id, user_id, source, title, cta_label, prompt, dedupe_key, chat_id)
    VALUES ('feed-owner','owner','automation','Test','Run','Go','key','active'),
           ('feed-other','other','automation','Test','Run','Go','key','waiting');
  `);
  const automation = await read("owner");
  assert.equal(automation.revision, project.revision);
  assert.equal(automation.page.items[0]?.isAutomation, true);
  assert.equal(automation.page.items[1]?.isAutomation, false);
  assert.equal(pageReads, 1);

  await pool.query(`UPDATE chat SET last_read_at = $1 WHERE id = 'unread'`, [new Date().toISOString()]);
  const markedRead = await read("owner");
  assert.notEqual(markedRead.revision, automation.revision);
  assert.equal(markedRead.page.items[2]?.presence, "idle");
  await insert("waiting", 0, "interaction.settled", { interactionId: "sign-in" });
  assert.equal((await read("owner")).page.items[1]?.presence, "idle");
  assert.equal(await countWaitingChatsForUser("owner"), 0);

  for (const key of ["PEARL_CHAT_ARCHIVE_SERVER", "PEARL_CHAT_ARCHIVE_READS"]) {
    const original = process.env[key];
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
    process.env[key] = "1";
  }
  await pool.query(`
    INSERT INTO chat_archive_fact(chat_id, source_key, occurred_at, fact)
    VALUES ('active', 'archive', '2030-01-01', '{"kind":"message","text":"**Archived**"}')
  `);
  const archived = await read("owner");
  assert.equal(archived.page.items[0]?.lastMessagePreview, "Archived");
  assert.deepEqual(archived.page, await listChatsPageByUser("owner"));

  await pool.query(`UPDATE desktop_sync_head SET retained_from = seq WHERE user_id = 'owner'`);
  assert.equal((await readSidebarRevision("owner", {
    seq: "0", chatIds: ["active"],
  }))?.chatChanged, true);

  await pool.query(`DROP TABLE desktop_sync_change`);
  assert.equal((await read("owner")).revision, null);
});
