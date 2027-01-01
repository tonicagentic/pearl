import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg, { type PoolClient } from "pg";

const migrationDir = new URL("../lib/db/migrations/", import.meta.url);
const journal = JSON.parse(readFileSync(new URL("meta/_journal.json", migrationDir), "utf8")) as
  { entries: { tag: string; idx: number; when: number }[] };
const migration = "0115_desktop_replica_journal";
const schema = (tag: string) => readFileSync(new URL(`${tag}.sql`, migrationDir), "utf8");

test("the desktop journal is the next additive migration", () => {
  const index = journal.entries.findIndex(entry => entry.tag === migration);
  assert.ok(index > 0);
  assert.equal(journal.entries[index].idx, journal.entries[index - 1].idx + 1);
  assert.ok(journal.entries[index].when > journal.entries[index - 1].when);
});

// PEARL_TEST_POSTGRES=1 node --import ./scripts/register-at-alias.mjs --test tests/desktop-journal.test.ts
// Migrate the real schema on a private Unix socket, never DATABASE_URL.
test("desktop journal on private PostgreSQL", { skip: process.env.PEARL_TEST_POSTGRES !== "1" }, async t => {
  const socket = mkdtempSync("/tmp/pearl-journal-");
  const data = `${socket}/data`;
  const pool = new pg.Pool({ host: socket, user: "tester", database: "postgres", statement_timeout: 8000 });
  let started = false;
  t.after(async () => {
    try { await pool.end(); } finally {
      if (started) execFileSync("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
      rmSync(socket, { recursive: true, force: true });
    }
  });
  execFileSync("initdb", ["-D", data, "-U", "tester", "-A", "trust", "--no-sync", "--locale=C", "-E", "UTF8"]);
  execFileSync("pg_ctl", ["-D", data, "-l", `${socket}/log`, "-o", `-k ${socket} -h '' -p 5432`, "-w", "start"]);
  started = true;
  assert.equal((await pool.query("SHOW unix_socket_directories")).rows[0].unix_socket_directories, socket);
  for (const { tag } of journal.entries) {
    if (tag === migration) break;
    // The historical 0034/0035 files contain the same ALTER verbatim.
    if (tag === "0035_even_hellfire_club") {
      assert.equal(schema(tag).trim(), schema("0034_anonymous_users").trim());
      continue;
    }
    try {
      await pool.query(schema(tag));
    } catch (error) {
      throw new Error(`Setting up ${tag} failed`, { cause: error });
    }
  }
  await pool.query(`
    CREATE ROLE pearl_main_runtime;
    CREATE ROLE unrelated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO pearl_main_runtime;
    INSERT INTO "user"(id, name, email) VALUES ('a','a','a@test'), ('b','b','b@test');
    INSERT INTO project(id, user_id, name) VALUES ('p','a','Project'), ('p2','a','Project Two');
    INSERT INTO chat(id, user_id, project_id) VALUES ('c','a','p'), ('c2','a',NULL);
    INSERT INTO project_note(id, user_id, project_id, title) VALUES ('n','a','p','note');
    INSERT INTO agent_attachment(id, user_id, name, media_type, byte_length) VALUES ('att','a','name','text/plain',1);
    INSERT INTO project_artifact(id, project_id, user_id, pathname, title)
      VALUES ('art','p','a','a/m.md','doc'), ('art2','p2','a','a/m.md','doc');
    INSERT INTO memory_scope(scope_key, user_id) VALUES ('s','a'), ('s2','a');
  `);
  await pool.query(schema(migration));
  await pool.query(schema("0116_desktop_replica_projection"));

  await t.test("feeds a paginated snapshot, catches up revocations, and keeps idle pulls cheap", async t => {
    const previousUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = `postgresql://tester@localhost:5432/postgres?host=${encodeURIComponent(socket)}`;
    const { getDb } = await import("../lib/db/client.ts");
    const dbPool = (getDb() as unknown as { $client: InstanceType<typeof pg.Pool> }).$client;
    t.after(async () => {
      await dbPool.end();
      if (previousUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousUrl;
    });
    const { desktopFeed } = await import("../lib/desktop-replica/feed.ts");
    const { ResetDesktopCursor } = await import("../lib/desktop-replica/checkpoints.ts");
    const { pruneDesktopSync } = await import("../lib/desktop-replica/retention.ts");
    const { sampleQueries } = await import("../lib/observability/query-sample.ts");
    const scope = { accountId: "feed", authMode: "email", headers: new Headers() };
    const secret = "local-feed-test-secret";
    await pool.query(`INSERT INTO "user"(id,name,email) VALUES ('feed','feed','feed@test');
      SELECT pearl_desktop_touch('feed','artifact','a');`);
    const calls: string[] = [];
    const rows = new Map([
      ["a", Array.from({ length: 60 }, (_, i) =>
        ({ kind: "file", id: `a:${i}`, revision: "r1", payload: { index: i } }))],
    ]);
    const pull = (cursor: string | null, accountId = scope.accountId) =>
      desktopFeed({ ...scope, accountId }, cursor, secret, async (_, kind, key) => {
        calls.push(`${kind}:${key}`);
        return rows.get(key) ?? [];
      });
    const one = await pull(null);
    assert.equal(one.snapshotComplete, false);
    assert.equal(one.changes.length, 24);
    const two = await pull(one.cursor);
    assert.deepEqual(await pull(one.cursor), two);
    assert.equal(two.changes[0]?.id, "a:24");
    assert.deepEqual(calls, ["artifact:a"]);
    await assert.rejects(pull(one.cursor, "b"), ResetDesktopCursor);
    await assert.rejects(pull(`${one.cursor}x`), ResetDesktopCursor);
    rows.set("b", [{ kind: "file", id: "b", revision: "r1", payload: { index: 0 } }]);
    await pool.query(`SELECT pearl_desktop_touch('feed','artifact','b');`);
    const three = await pull(two.cursor);
    assert.equal(three.snapshotComplete, false);
    assert.equal(three.changes.length, 13);
    rows.delete("a");
    // Supersede b inside the captured catch-up window; the later a
    // revocation is then also inside its extended window.
    await pool.query(`SELECT pearl_desktop_touch('feed','artifact','a');
      SELECT pearl_desktop_touch('feed','artifact','b');`);
    let page = three;
    const removals: string[] = [];
    for (let i = 0; page.hasMore && i < 10; i++) {
      page = await pull(page.cursor);
      assert.equal(page.snapshotComplete, !page.hasMore);
      assert.ok(page.removed.every(record => record.revoked));
      removals.push(...page.removed.map(record => record.id));
    }
    assert.equal(page.snapshotComplete, true);
    assert.equal(removals.length, 60);
    assert.deepEqual(new Set(removals), new Set(Array.from({ length: 60 }, (_, i) => `a:${i}`)));
    const idle = page.cursor;
    calls.length = 0;
    const measured = await sampleQueries(() => pull(idle));
    page = measured.result;
    assert.equal(page.cursor, idle);
    assert.deepEqual(page.changes, []);
    assert.deepEqual(page.removed, []);
    assert.deepEqual(calls, []);
    assert.equal(measured.sample.queries, 1);
    assert.equal(measured.sample.rows, 1);
    await pool.query(`UPDATE desktop_sync_projection_key SET removed_at = now() - interval '40 days'
      WHERE user_id = 'feed' AND entity_key = 'a'`);
    const remainingKeys = async () => (await pool.query(
      "SELECT count(*)::int AS count FROM desktop_sync_projection_key WHERE user_id='feed' AND entity_key='a'",
    )).rows[0].count;
    await pruneDesktopSync();
    assert.equal(await remainingKeys(), 60);
    await pool.query(`UPDATE desktop_sync_change SET recorded_at = now() - interval '40 days'
      WHERE user_id = 'feed' AND seq < 4`);
    await pruneDesktopSync();
    assert.equal(await remainingKeys(), 0);
    assert.deepEqual((await pool.query("SELECT seq FROM desktop_sync_change WHERE user_id='feed'")).rows,
      [{ seq: "4" }]);
    assert.equal((await pool.query("SELECT retained_from FROM desktop_sync_head WHERE user_id='feed'")).rows[0].retained_from, "3");
    await assert.rejects(pull(one.cursor), ResetDesktopCursor);
    assert.equal((await pull(idle)).cursor, idle);

    await t.test("reports coverage only after the reconciled files have been delivered", async () => {
      await pool.query(`INSERT INTO "user"(id,name,email) VALUES ('inventory','inventory','inventory@test')`);
      let reconciliations = 0;
      const owner = { ...scope, accountId: "inventory" };
      const inventoryPull = (cursor: string | null) => desktopFeed(owner, cursor, secret,
        async () => Array.from({ length: 60 }, (_, i) =>
          ({ kind: "file", id: `backfill:${i}`, revision: "r1", payload: {} })),
        async () => {
          if (++reconciliations === 1) return false;
          await pool.query(`SELECT pearl_desktop_touch('inventory','artifact','backfill')`);
          return true;
        });
      let response = await inventoryPull(null);
      assert.equal(response.coverage, "partial");
      assert.equal(response.snapshotComplete, true);
      let delivered = 0;
      do {
        response = await inventoryPull(response.cursor);
        delivered += response.changes.length;
        assert.equal(response.coverage, response.hasMore ? "partial" : "complete");
      } while (response.hasMore && delivered < 60);
      assert.equal(delivered, 60);
      assert.equal(reconciliations, 2);
      const idle = await sampleQueries(() => inventoryPull(response.cursor));
      assert.equal(idle.sample.queries, 1);
      assert.equal(idle.result.cursor, response.cursor);
      assert.equal(idle.result.coverage, "complete");
      assert.equal(reconciliations, 2);
    });

    await t.test("negotiates v2 on the authenticated route with the real projection loader", async t => {
      const fixtureModules: Record<string, string> = {
        "@/lib/setup": `export const getSetupStatus = () => ({ appReady: true, authMode: "email", storageMode: "database" })`,
        "@/lib/session": `export const getServerViewer = (_, headers) =>
          headers.get("authorization") === "Bearer local-fixture" ? { id: "wire" } : null`,
      };
      const hooks = registerHooks({
        resolve(name, context, next) {
          if (Object.hasOwn(fixtureModules, name)) return {
            shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(fixtureModules[name]!)}`,
          };
          return next(name, context);
        },
      });
      t.after(() => hooks.deregister());
      const keys = ["BETTER_AUTH_SECRET", "PEARL_DESKTOP_SYNC_V2", "VERCEL_ENV",
        "EVE_MEMORY_BLOB_STORE_ID", "EVE_MEMORY_BLOB_READ_WRITE_TOKEN"] as const;
      const environment = Object.fromEntries(keys.map(key => [key, process.env[key]]));
      t.after(() => {
        for (const key of keys) {
          if (environment[key] === undefined) delete process.env[key];
          else process.env[key] = environment[key];
        }
      });
      process.env.BETTER_AUTH_SECRET = secret;
      process.env.PEARL_DESKTOP_SYNC_V2 = "1";
      process.env.VERCEL_ENV = "development";
      delete process.env.EVE_MEMORY_BLOB_STORE_ID;
      delete process.env.EVE_MEMORY_BLOB_READ_WRITE_TOKEN;
      await pool.query(`INSERT INTO "user"(id,name,email) VALUES ('wire','wire','wire@test');
        INSERT INTO desktop_sync_head(user_id,seq) VALUES ('wire',0);
        INSERT INTO desktop_sync_source(user_id,kind,entity_key,seq) VALUES ('wire','memory','',0);
        INSERT INTO project_note (id,user_id,title) VALUES ('wire-note','wire','Wire note');`);
      const { GET } = await import("../app/api/desktop-sync/route.ts");
      const get = (cursor?: string, authenticated = true) => {
        const url = new URL("http://localhost/api/desktop-sync?version=2");
        if (cursor) url.searchParams.set("cursor", cursor);
        return GET(new Request(url, { headers: authenticated ? { authorization: "Bearer local-fixture" } : {} }));
      };
      assert.equal((await get(undefined, false)).status, 401);
      const snapshot = await get();
      assert.equal(snapshot.status, 200);
      assert.equal(snapshot.headers.get("cache-control"), "private, no-store");
      const body = await snapshot.json();
      assert.equal(body.protocolVersion, 2);
      assert.equal(body.snapshotComplete, true);
      assert.equal(body.coverage, "partial");
      assert.equal(body.changes[0]?.title, "Wire note");
      assert.equal((await pool.query("SELECT count(*)::int AS count FROM memory_scope WHERE user_id='wire'")).rows[0].count, 1);
      assert.deepEqual((await (await get(body.cursor)).json()).changes, []);
      await pool.query(`DELETE FROM project_note WHERE id='wire-note'`);
      const after = await (await get(body.cursor)).json();
      assert.deepEqual(after.removed.map(({ kind, id }: {kind: string; id: string}) => [kind, id]),
        [["note", "wire-note"]]);
    });
  });

  const head = async (id = "a") =>
    (await pool.query<{ seq: string }>("SELECT seq FROM desktop_sync_head WHERE user_id = $1", [id])).rows[0]?.seq;
  const entries = async (after: string | undefined, id = "a") =>
    (await pool.query<{ key: string }>(`
      SELECT kind || ':' || entity_key AS key FROM desktop_sync_change WHERE user_id = $1 AND seq > $2 ORDER BY seq
    `, [id, after ?? "0"])).rows.map(row => row.key);
  const changes = async (sql: string, keys: string[]) => {
    const before = await head();
    await pool.query(sql);
    assert.deepEqual((await entries(before)).sort(), [...keys].sort(), sql);
  };
  const pid = async (client: PoolClient) =>
    (await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0].pid;
  const waitForLock = async (blockedPid: number, blockerPid: number) => {
    for (let i = 0; i < 100; i++) {
      if ((await pool.query<{ blocked: boolean }>(
        "SELECT $2::integer = ANY(pg_blocking_pids($1)) AS blocked", [blockedPid, blockerPid],
      )).rows[0].blocked) return;
      await delay(20);
    }
    assert.fail(`${blockedPid} did not wait for ${blockerPid}`);
  };

  await t.test("seeds keys without historic changes and grants the runtime role", async () => {
    assert.equal(await head(), "0");
    assert.equal(await head("b"), "0");
    assert.deepEqual(await entries("0"), []);
    assert.deepEqual((await pool.query("SELECT kind, seq FROM desktop_sync_source WHERE user_id = 'b'")).rows,
      [{ kind: "memory", seq: "0" }]);
    assert.deepEqual((await pool.query(`
      SELECT kind || ':' || entity_key AS key, seq FROM desktop_sync_source WHERE user_id = 'a' ORDER BY key
    `)).rows, ["artifact:a/m.md", "attachment:att", "chat:c", "chat:c2", "memory:", "note:n", "project:p", "project:p2"]
      .map(key => ({ key, seq: "0" })));
    await assert.rejects(pool.query(`
      BEGIN; SET LOCAL ROLE unrelated; SELECT pearl_desktop_touch('a','artifact','no'); COMMIT
    `), /permission denied/);
    await pool.query("ROLLBACK");
    await changes(`
      BEGIN; SET LOCAL ROLE pearl_main_runtime;
      UPDATE chat SET title = 'runtime role' WHERE id = 'c';
      SELECT pearl_desktop_touch('a','artifact','a/direct.md'); COMMIT
    `, ["artifact:a/direct.md", "chat:c", "project:p"]);
    await pool.query(`INSERT INTO "user"(id, name, email) VALUES ('new','new','new@test')`);
    assert.equal(await head("new"), undefined);
    await pool.query("SELECT pearl_desktop_touch('new','artifact','new/file')");
    assert.equal(await head("new"), "1");
  });

  await t.test("batches chat history and archive writes without same-row no-ops", async () => {
    await changes(`INSERT INTO chat_event(id, chat_id, event_index, event)
      SELECT 'e'||n, 'c', n, '{"type":"fixture"}' FROM generate_series(1, 200) AS n`, ["chat:c"]);
    await changes(`UPDATE chat_event SET event = event WHERE chat_id = 'c'`, []);
    await changes(`UPDATE chat_event SET chat_id = 'c2' WHERE id IN ('e1','e2')`, ["chat:c", "chat:c2"]);
    await changes(`INSERT INTO chat_archive_fact(chat_id, source_key, occurred_at, fact)
      VALUES ('c','arch1',now(),'{"kind":"message"}'), ('c','arch2',now(),'{"kind":"message"}')`, ["chat:c"]);
    await changes("DELETE FROM chat_event WHERE id IN ('e1','e2')", ["chat:c2"]);
  });

  await t.test("journals project dependencies, notes, attachments, and committed memory version", async () => {
    await changes(`INSERT INTO area(id,user_id,name) VALUES ('ar','a','Area')`, []);
    await changes(`INSERT INTO issue(id,user_id,area_id,project_id,title)
      VALUES ('i','a','ar','p','Task')`, ["project:p"]);
    await changes("UPDATE area SET name = 'Renamed' WHERE id = 'ar'", ["project:p"]);
    await changes("UPDATE issue SET project_id = 'p2' WHERE id = 'i'", ["project:p", "project:p2"]);
    await changes(`INSERT INTO project_goal(id,user_id,project_id,title)
      VALUES ('g','a','p','Goal')`, ["project:p"]);
    await changes(`INSERT INTO project_update(id,user_id,project_id,goal_id,body)
      VALUES ('u','a','p2','g','Update')`, ["project:p2"]);
    await changes("UPDATE project_goal SET title = 'Renamed' WHERE id = 'g'", ["project:p", "project:p2"]);
    await changes(`INSERT INTO project_link(id,user_id,project_id,title,url)
      VALUES ('l','a','p','Link','https://example.test')`, ["project:p"]);
    await changes(`INSERT INTO project_label(id,user_id,name) VALUES ('label','a','Label')`, []);
    await changes(`INSERT INTO project_label_assignment(id,user_id,project_id,label_id)
      VALUES ('label-link','a','p','label')`, ["project:p"]);
    await changes("UPDATE project_label SET color = 'red' WHERE id = 'label'", ["project:p"]);
    await changes("DELETE FROM project_label WHERE id = 'label'", ["project:p"]);
    await changes(`INSERT INTO workbench_pin(id,user_id,owner,name) VALUES ('w','a','org','repo')`, []);
    await changes(`INSERT INTO project_pin(id,project_id,pin_id) VALUES ('pin','p','w')`, ["project:p"]);
    await changes("UPDATE workbench_pin SET name = 'other' WHERE id = 'w'", ["project:p"]);
    await changes("DELETE FROM workbench_pin WHERE id = 'w'", ["project:p"]);
    await changes("UPDATE project SET name = 'Renamed' WHERE id = 'p'", ["project:p", "note:n"]);
    await changes("UPDATE project_note SET markdown = 'edited' WHERE id = 'n'", ["note:n", "project:p"]);
    await changes("UPDATE agent_attachment SET name = 'edited' WHERE id = 'att'", ["attachment:att"]);
    await changes("UPDATE agent_attachment SET pages = '[]' WHERE id = 'att'", []);
    await changes("UPDATE project_artifact SET pathname = 'a/new.md' WHERE id = 'art'",
      ["artifact:a/m.md", "artifact:a/new.md", "project:p"]);
    await changes("UPDATE memory_scope SET version = version WHERE scope_key = 's'", []);
    await changes(`WITH acquired AS (
        UPDATE memory_scope SET version = version + 1 WHERE user_id = 'a' RETURNING scope_key
      ), facts AS (
        INSERT INTO memory_fact (scope_key, fact_index, ciphertext) SELECT scope_key, 0, 'opaque' FROM acquired
      ), aliases AS (
        INSERT INTO desktop_replica_memory_alias (user_id, scope_key, record_id, fact_index)
        SELECT 'a', scope_key, '00000000-0000-0000-0000-000000000001', 0 FROM acquired
      )
      INSERT INTO desktop_replica_memory_receipt (user_id, scope_key, mutation_id, record_id, fact_index, revision, deleted)
      SELECT 'a', scope_key, '00000000-0000-0000-0000-000000000002', '0', 0, '1', false FROM acquired`, ["memory:"]);
  });

  await t.test("orders committed writes by account head and never publishes rollbacks", async () => {
    const a = await pool.connect();
    const b = await pool.connect();
    try {
      const [aPid, bPid] = await Promise.all([pid(a), pid(b)]);
      const before = await head();
      await a.query("BEGIN");
      await a.query("SELECT pearl_desktop_touch('a','artifact','first')");
      const pending = b.query("SELECT pearl_desktop_touch('a','artifact','second')");
      // Register an error handler now, even if a lock assertion fails first.
      void pending.catch(() => {});
      await waitForLock(bPid, aPid);
      assert.equal(await head(), before);
      await pool.query("SELECT pearl_desktop_touch('b','artifact','independent')");
      assert.equal(await head("b"), "1");
      await a.query("COMMIT");
      await pending;
      assert.deepEqual(await entries(before), ["artifact:first", "artifact:second"]);
      const committed = await head();
      await a.query("BEGIN");
      await a.query("SELECT pearl_desktop_touch('a','artifact','rolled-back')");
      await a.query("ROLLBACK");
      assert.equal(await head(), committed);
      assert.deepEqual(await entries(committed), []);
      assert.equal((await pool.query("SELECT * FROM desktop_sync_source WHERE entity_key = 'rolled-back'")).rowCount, 0);
    } finally {
      await a.query("ROLLBACK");
      a.release();
      b.release();
    }
  });

  await t.test("resolves reverse dependencies after an earlier writer commits", async () => {
    const link = await pool.connect();
    const rename = await pool.connect();
    try {
      const [linkPid, renamePid] = await Promise.all([pid(link), pid(rename)]);
      await pool.query("INSERT INTO project_label(id,user_id,name) VALUES ('new-label','a','new label')");
      const before = await head();
      await link.query("BEGIN");
      await link.query(`INSERT INTO project_label_assignment(id,user_id,project_id,label_id)
        VALUES ('new-label-link','a','p2','new-label')`);
      const pending = rename.query("UPDATE project_label SET name = 'new name' WHERE id = 'new-label'");
      void pending.catch(() => {});
      await waitForLock(renamePid, linkPid);
      await link.query("COMMIT");
      await pending;
      assert.deepEqual(await entries(before), ["project:p2", "project:p2"]);
    } finally {
      await link.query("ROLLBACK");
      link.release();
      rename.release();
    }
  });

  await t.test("handles concurrent owner transfers and cascade tombstones", async () => {
    await pool.query(`
      INSERT INTO project(id, user_id, name) VALUES ('temporary-project','a','Transfer');
      INSERT INTO project_note(id, user_id, project_id, title) VALUES ('temporary-note','a','temporary-project','note');
    `);
    const bBeforeNote = await head("b");
    await changes("UPDATE project_note SET user_id = 'b' WHERE id = 'temporary-note'",
      ["note:temporary-note", "project:temporary-project"]);
    assert.deepEqual(await entries(bBeforeNote, "b"), ["note:temporary-note"]);
    const bBeforeProject = await head("b");
    await changes("UPDATE project SET user_id = 'b' WHERE id = 'temporary-project'", ["project:temporary-project"]);
    assert.deepEqual(await entries(bBeforeProject, "b"), ["project:temporary-project", "note:temporary-note"]);

    const transfer = await pool.connect();
    const event = await pool.connect();
    const oldOwner = await head();
    const newOwner = await head("b");
    try {
      const [transferPid, eventPid] = await Promise.all([pid(transfer), pid(event)]);
      await transfer.query("BEGIN");
      await transfer.query("UPDATE chat SET user_id = 'b', project_id = NULL WHERE id = 'c'");
      const pending = event.query("INSERT INTO chat_event(id, chat_id, event_index) VALUES ('race','c',500)");
      void pending.catch(() => {});
      await waitForLock(eventPid, transferPid);
      await transfer.query("COMMIT");
      await pending;
    } finally {
      await transfer.query("ROLLBACK");
      transfer.release();
      event.release();
    }
    assert.deepEqual(await entries(oldOwner), ["chat:c", "project:p"]);
    assert.deepEqual(await entries(newOwner, "b"), ["chat:c", "chat:c"]);
    const priorB = await head("b");
    await pool.query("DELETE FROM chat WHERE id = 'c'");
    assert.deepEqual(await entries(priorB, "b"), ["chat:c"]);
    assert.equal((await pool.query(`
      SELECT seq FROM desktop_sync_source WHERE user_id = 'b' AND kind = 'chat' AND entity_key = 'c'
    `)).rows[0]?.seq, await head("b"));
    const before = await head();
    await pool.query("DELETE FROM project WHERE id = 'p'");
    for (const key of ["project:p", "project:p2", "note:n", "artifact:a/new.md"]) {
      assert.ok((await entries(before)).includes(key), key);
    }
    assert.equal((await pool.query("SELECT project_id FROM project_note WHERE id = 'n'")).rows[0].project_id, null);
    await pool.query("DELETE FROM \"user\" WHERE id = 'a'");
    await pool.query("SELECT pearl_desktop_touch('a','artifact','never-recreate')");
    assert.equal(await head(), undefined);
    assert.deepEqual(await entries("0"), []);
    assert.equal((await pool.query("SELECT * FROM desktop_sync_source WHERE user_id = 'a'")).rowCount, 0);
  });
});
