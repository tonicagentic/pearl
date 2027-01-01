import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
import pg from "pg";

const migrations = new URL("../lib/db/migrations/", import.meta.url);
const sql = (tag: string) => readFileSync(new URL(`${tag}.sql`, migrations), "utf8");
const scope = (accountId: string) => ({ accountId, authMode: "email", headers: new Headers() });

test("desktop transcript range journal and feed", { skip: process.env.PEARL_TEST_POSTGRES !== "1" }, async t => {
  const socket = mkdtempSync("/tmp/pearl-ranges-");
  const directory = `${socket}/pg`;
  const bootstrap = new pg.Pool({ host: socket, user: "tester", database: "postgres", statement_timeout: 8000 });
  let runtime: InstanceType<typeof pg.Pool> | undefined;
  let started = false;
  const env = ["DATABASE_URL", "PEARL_CHAT_ARCHIVE_SERVER", "PEARL_CHAT_ARCHIVE_READS"] as const;
  const previous = env.map(key => process.env[key]);
  t.after(async () => {
    try { await Promise.all([bootstrap.end(), runtime?.end()]); } finally {
      if (started) execFileSync("pg_ctl", ["-D", directory, "-m", "fast", "-w", "stop"]);
      rmSync(socket, { recursive: true, force: true });
      for (const [i, key] of env.entries()) {
        if (previous[i] === undefined) delete process.env[key];
        else process.env[key] = previous[i];
      }
    }
  });
  execFileSync("initdb", ["-D", directory, "-U", "tester", "-A", "trust", "--no-sync", "--locale=C", "-E", "UTF8"]);
  execFileSync("pg_ctl", ["-D", directory, "-l", `${socket}/log`, "-o", `-k ${socket} -h ''`, "-w", "start"]);
  started = true;
  assert.equal((await bootstrap.query("SHOW unix_socket_directories")).rows[0].unix_socket_directories, socket);
  const journal = JSON.parse(readFileSync(new URL("meta/_journal.json", migrations), "utf8")) as
    { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    if (tag === "0115_desktop_replica_journal") break;
    if (tag !== "0035_even_hellfire_club") await bootstrap.query(sql(tag));
  }
  await bootstrap.query(sql("0115_desktop_replica_journal"));
  await bootstrap.query(sql("0116_desktop_replica_projection"));
  await bootstrap.query(`
    INSERT INTO "user"(id, name, email) VALUES ('a','a','a@test'), ('b','b','b@test');
    INSERT INTO chat(id, user_id, title) VALUES ('chat:1','a','Transcript'), ('archive','a','Archive');
    INSERT INTO chat_event(id, chat_id, event_index, event)
    SELECT 'e' || n, 'chat:1', n,
      jsonb_build_object('type', 'content.completed', 'data', jsonb_build_object(
        'kind','text', 'phase','reply', 'value','Message ' || n || ' ' || repeat('s', 200)))
    FROM generate_series(0, 2048) n;
    INSERT INTO chat_archive_fact(sequence, chat_id, source_key, session_id, turn_id, occurred_at, fact)
      OVERRIDING SYSTEM VALUE VALUES
      (1,'archive','reply','session','turn','2026-01-05',
        '{"kind":"reply-part","partId":"p","text":"Reply","references":[]}'),
      (2,'archive','tool','session','turn','2026-01-04','{"kind":"tool","callId":"c","label":"Search"}'),
      (64,'archive','first','session','turn','2026-01-03',
        '{"kind":"message","role":"user","text":"First","references":[{"name":"note.txt"}]}');
  `);
  const beforeMigration = (await bootstrap.query("SELECT seq FROM desktop_sync_head WHERE user_id = 'a'")).rows[0].seq;
  await bootstrap.query(sql("0118_desktop_chat_ranges"));
  const seeded = (await bootstrap.query(`SELECT kind, entity_key FROM desktop_sync_change WHERE user_id = 'a'
    AND seq > $1 ORDER BY kind, entity_key`, [beforeMigration])).rows;
  assert.equal(seeded.filter(row => row.kind === "chat-event-range").length, 9);
  assert.equal(seeded.filter(row => row.kind === "chat-archive-range").length, 2);

  process.env.DATABASE_URL = `postgresql://tester@localhost:5432/postgres?host=${encodeURIComponent(socket)}`;
  process.env.PEARL_CHAT_ARCHIVE_SERVER = process.env.PEARL_CHAT_ARCHIVE_READS = "0";
  const { getDb } = await import("../lib/db/client.ts");
  const { readDesktopGroup } = await import("../lib/desktop-replica/projections.ts");
  const { desktopFeed } = await import("../lib/desktop-replica/feed.ts");
  const { sampleQueries } = await import("../lib/observability/query-sample.ts");
  runtime = (getDb() as unknown as { $client: InstanceType<typeof pg.Pool> }).$client;
  assert.equal((await runtime.query("SHOW unix_socket_directories")).rows[0].unix_socket_directories, socket);
  const sqlReads: { text: string; args: unknown[] }[] = [];
  const runQuery = runtime.query.bind(runtime) as (...args: unknown[]) => unknown;
  runtime.query = ((...args: [string | pg.QueryConfig, unknown[]?]) => {
    sqlReads.push({ text: typeof args[0] === "string" ? args[0] : args[0].text, args: args[1] ?? [] });
    return runQuery(...args);
  }) as typeof runtime.query;
  const groups: string[] = [];
  const pull = (cursor: string | null, user = "a") =>
    desktopFeed(scope(user), cursor, "local-test-secret", async (owner, kind, key) => {
      groups.push(`${kind}/${key}`);
      return kind === "memory" ? [] : readDesktopGroup(owner, kind, key);
    });
  async function drain(cursor: string | null, user = "a") {
    let page = await pull(cursor, user);
    const changes = [...page.changes], removed = [...page.removed];
    for (let i = 0; page.hasMore && i < 50; i++) {
      page = await pull(page.cursor, user);
      changes.push(...page.changes);
      removed.push(...page.removed);
    }
    assert.equal(page.hasMore, false);
    return { cursor: page.cursor, changes, removed };
  }

  const first = await drain(null);
  assert.equal(first.changes.filter(row => row.kind === "chat-events").length, 9);
  assert.equal(first.changes.find(row => row.kind === "chat-detail" && row.id === "chat:1")?.payload.hydratedFromIndex, 2048);
  assert.ok(first.changes.find(row => row.id === "chat:1:range:256")?.text?.includes("Message 0 "));
  assert.ok(!sqlReads.some(query => /chat_archive_(display|fact)/.test(query.text)));
  assert.deepEqual(await readDesktopGroup(scope("b"), "chat-event-range", "chat:1:0"), []);

  // Expire the response page caches: append must not even reload stable
  // ranges from source as a side effect of their continuation cache expiring.
  await bootstrap.query(`UPDATE desktop_sync_projection_page SET expires_at = now() - interval '1 minute'`);
  await bootstrap.query(`
    INSERT INTO chat_event(id,chat_id,event_index,event) VALUES
      ('new','chat:1',2049,'{"type":"content.completed","data":{"kind":"text","value":"New tail"}}');
    UPDATE chat SET updated_at = clock_timestamp() WHERE id = 'chat:1';
  `);
  groups.length = 0;
  sqlReads.length = 0;
  const append = await sampleQueries(() => drain(first.cursor));
  assert.deepEqual(groups, ["chat-event-range/chat:1:2048", "chat/chat:1"]);
  assert.deepEqual(append.result.changes.map(row => row.id), ["chat:1:range:2304", "chat:1", "chat:1"]);
  assert.equal(append.result.removed.length, 0);
  const bodyReads = sqlReads.filter(query => /from "?chat_event\b|join "?chat_event\b/i.test(query.text));
  assert.equal(bodyReads.length, 3); // MAX index metadata, tail JSON, and display range.
  assert.equal(bodyReads.filter(query => query.args.includes(2048)).length, 2);
  assert.ok(append.sample.estimatedResultBytes < 25_000, JSON.stringify(append.sample));
  assert.ok(append.sample.rows < 30, JSON.stringify(append.sample));
  t.diagnostic(`ordinary append: ${append.sample.rows} returned rows, ${append.sample.estimatedResultBytes} estimated result bytes across ${append.sample.queries} queries`);

  const idle = await sampleQueries(() => pull(append.result.cursor));
  assert.equal(idle.sample.queries, 1);
  assert.deepEqual(idle.result.changes, []);
  await bootstrap.query(`
    UPDATE chat_event SET event = jsonb_set(event, '{data,value}', '"Backfilled text"') WHERE id = 'e3';
    DELETE FROM chat_event WHERE id IN ('e512', 'e513');
  `);
  const repair = await drain(append.result.cursor);
  assert.deepEqual(repair.changes.filter(row => row.kind === "chat-events").map(row => row.id).sort(),
    ["chat:1:range:256", "chat:1:range:768"]);
  assert.match(repair.changes.find(row => row.id === "chat:1:range:256")?.text ?? "", /Backfilled text/);
  assert.doesNotMatch(repair.changes.find(row => row.id === "chat:1:range:768")?.text ?? "", /Message 512 /);

  await bootstrap.query(`
    INSERT INTO chat_event(id,chat_id,event_index,event) VALUES
      ('boundary','chat:1',2304,'{"type":"turn.started","data":{}}');
  `);
  const boundary = await drain(repair.cursor);
  assert.deepEqual(boundary.changes.filter(row => row.kind === "chat-events"), []);
  assert.equal(boundary.changes.find(row => row.kind === "chat-detail")?.payload.hydratedFromIndex, 2304);
  assert.equal(boundary.changes.find(row => row.kind === "chat")?.payload.lastMessagePreview, "New tail");

  await bootstrap.query(`
    UPDATE chat_event SET event = jsonb_set(event, '{data,value}', to_jsonb(repeat('x', 2000000))) WHERE id = 'e3';
  `);
  const oversized = await drain(boundary.cursor);
  const oversizedRange = oversized.changes.find(row => row.id === "chat:1:range:256");
  assert.equal(oversizedRange?.availability, "onlineOnly");
  assert.ok(Buffer.byteLength(JSON.stringify(oversizedRange)) < 1_500_000);

  // Opt in before bootstrapping (a reader flag rollout needs a rebootstrap).
  process.env.PEARL_CHAT_ARCHIVE_SERVER = process.env.PEARL_CHAT_ARCHIVE_READS = "1";
  await bootstrap.query(`DELETE FROM desktop_sync_projection_page WHERE user_id = 'a'`);
  const archiveInitial = await drain(null);
  assert.ok(archiveInitial.changes.some(row => row.id === "archive:head"));
  assert.ok(archiveInitial.changes.some(row => row.id === "archive:range:64"));
  const archiveRead = () => readDesktopGroup(scope("a"), "chat-archive-range", "archive:0");
  const initialEntries = (await archiveRead())[0]?.payload.entries as { id: string; outcome?: string }[];
  assert.deepEqual(initialEntries.map(entry => entry.id), ["tool"]);
  assert.equal(initialEntries[0]?.outcome, null);
  await bootstrap.query(`
    INSERT INTO chat_archive_fact(sequence,chat_id,source_key,session_id,turn_id,occurred_at,fact)
      OVERRIDING SYSTEM VALUE VALUES
      (129,'archive','settled','session','turn','2026-01-06','{"kind":"turn","outcome":"completed","reply":["p"]}'),
      (130,'archive','tool-result','session','turn','2026-01-06','{"kind":"tool-outcome","callId":"c","outcome":"completed"}'),
      (131,'archive','backdated','session','turn','2026-01-02',
        '{"kind":"message","role":"assistant","text":"Backdated","references":[]}');
  `);
  const archiveRepair = await drain(archiveInitial.cursor);
  const archiveRange = archiveRepair.changes.find(row => row.id === "archive:range:0");
  const archiveEntries = archiveRange?.payload.entries as { id: string; outcome?: string }[];
  assert.deepEqual(archiveEntries.map(entry => entry.id), ["tool", "reply"]);
  assert.equal(archiveEntries[0]?.outcome, "completed");
  assert.equal((archiveRepair.changes.find(row => row.id === "archive:range:128")?.payload.entries as { id: string }[])[0]?.id,
    "backdated");
  assert.ok(!archiveRepair.changes.some(row => row.id === "archive:range:64"));

  await bootstrap.query(`UPDATE chat SET user_id = 'b' WHERE id = 'chat:1'`);
  const revoked = await drain(archiveRepair.cursor);
  assert.equal(revoked.removed.filter(row => row.kind === "chat-events" && row.revoked).length, 9);
  assert.deepEqual(await readDesktopGroup(scope("a"), "chat-event-range", "chat:1:0"), []);
  const granted = await drain(null, "b");
  assert.equal(granted.changes.filter(row => row.kind === "chat-events").length, 9);
  await bootstrap.query(`DELETE FROM chat WHERE id = 'chat:1'`);
  const deleted = await drain(granted.cursor, "b");
  assert.equal(deleted.removed.filter(row => row.kind === "chat-events" && row.revoked).length, 9);
});
