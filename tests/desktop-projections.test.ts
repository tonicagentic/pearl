import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { Pool } from "pg";

import { artifactsPrefix } from "../agent/lib/artifacts.ts";
import type { Scope } from "../lib/desktop-replica/source.ts";

const a: Scope = { accountId: "a", authMode: "email", headers: new Headers() };
const b: Scope = { ...a, accountId: "b" };
const objectPath = `${artifactsPrefix({ principalId: "a", principalType: "user" })}uploads/af86a1f0-7299-4c65-9087-ee4271abf516/readme.md`;
const digest = createHash("sha256").update("abc").digest("hex");
const fixture = { reads: [] as string[], fail: false, large: false, missing: false, miscompare: false, deleted: false };
Object.defineProperty(globalThis, "desktopProjectionFixture", { value: fixture });

const empty = (name: string) => `export const ${name} = (user, project) => {
  if (user !== "a" || project !== "p") throw Error("unrelated project scope");
  return [];
}`;
const stubs: Record<string, string> = {
  "@vercel/blob": `
    const f = globalThis.desktopProjectionFixture;
    export class BlobNotFoundError extends Error {}
    export const del = () => { throw Error("unexpected blob delete"); };
    export const list = () => { throw Error("unexpected blob list"); };
    export const put = () => { throw Error("unexpected blob put"); };
    export const issueSignedToken = () => { throw Error("unexpected blob token"); };
    export const presignUrl = () => { throw Error("unexpected presign"); };
    export async function head(path) {
      f.reads.push("head:" + path);
      if (f.fail) throw new Error("storage unavailable");
      if (f.missing) throw new BlobNotFoundError();
      return { pathname: path, size: f.large ? 70_000_000 : 3, uploadedAt: new Date(0), etag: "v1" };
    }
    export async function get(path) {
      f.reads.push("get:" + path);
      return { statusCode: 200, blob: { etag: f.miscompare ? "v2" : "v1", size: 3, contentType: "text/plain" },
        stream: new Response("abc").body };
    }`,
  "@/lib/library/artifact-catalog": `
    import { artifactsPrefix, isSafeScopedArtifactPathname } from ${JSON.stringify(new URL("../agent/lib/artifacts.ts", import.meta.url).href)};
    const f = globalThis.desktopProjectionFixture, fixturePath = ${JSON.stringify(objectPath)};
    export function scopedArtifactPrefix(user, path) {
      const prefix = artifactsPrefix({ principalType: "user", principalId: user });
      return prefix && (path === undefined || !path.includes("?") && isSafeScopedArtifactPathname(path, prefix)) ? prefix : null;
    }
    export async function catalogArtifact(user, path) {
      if (f.fail) throw new Error("catalog unavailable");
      if (user !== "a" || path !== fixturePath || f.missing) return null;
      return { pathname: path, state: f.deleted ? "deleted" : f.large ? "onlineOnly" : "available",
        objectPath: path, size: f.large ? 70_000_000 : 3, uploadedAt: new Date(0).toISOString(),
        etag: "v1", digest: ${JSON.stringify(digest)} };
    }
    export async function catalogArtifacts(user, paths) {
      return new Map((await Promise.all(paths.map(path => catalogArtifact(user, path))))
        .filter(Boolean).map(row => [row.pathname, row]));
    }
    export const visibleArtifacts = () => { throw Error("unexpected whole library read"); };`,
  "@/lib/custom-agents/store": `export const listCustomAgents = (user, option) => {
    if (user !== "a" || option.projectId !== "p") throw Error("unrelated agents");
    return [];
  }`,
  "@/lib/db/issues": empty("listProjectIssues"),
  "@/lib/db/project-artifacts": `export const listProjectArtifacts = (user, project) => {
    if (user !== "a" || project !== "p") throw Error("unrelated artifacts");
    return [{ id: "linked", pathname: ${JSON.stringify(objectPath)} },
      { id: "blocked", pathname: "artifacts/another-account/no.md" }];
  }
  export const desktopLinkedArtifact = (user, pathname) =>
    user === "a" && pathname === ${JSON.stringify(objectPath)} ? { createdAt: new Date(0).toISOString() } : null;`,
  "@/lib/db/project-code": `export const projectCodeEnvelope = async (user, project) => {
    if (user !== "a" || project !== "p") throw Error("unrelated code");
    return { settings: { defaultEnvironment: "cloud" }, roots: [], sessions: [] };
  }`,
  "@/lib/db/project-goals": empty("listProjectGoals"),
  "@/lib/db/project-labels": empty("listLabelsForProject"),
  "@/lib/db/project-links": empty("listProjectLinks"),
  "@/lib/db/project-notes": empty("listProjectNotes") + `
    export const getNote = (user, id) => user === "a" && id === "n"
      ? { id, title: "Test", markdown: "# Hello\\nworld", projectId: null } : null;`,
  "@/lib/db/project-updates": empty("listProjectUpdates"),
  "@/lib/db/projects": empty("listProjectChats") + `
    export const getProject = (user, id) => user === "a" && id === "p"
      ? { id, name: "Fixture", instructions: "Test", status: "active", priority: "none",
        startDate: null, targetDate: null, createdAt: new Date(0), updatedAt: new Date(0) } : null;`,
  "@/lib/db/workbench-pins": empty("listProjectPins"),
  "@/lib/project-files": `export const stripProjectFileFrontmatter = (markdown) => ({ markdown });`,
  "./memory": `export const desktopMemoryRecords = ({ accountId }) => [{ kind: "memory", id: accountId, revision: "1", payload: {} }];`,
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(stubs, specifier)) return {
      shortCircuit: true,
      url: `data:text/javascript,${encodeURIComponent(stubs[specifier]!)}`,
    };
    return next(specifier, context);
  },
});
const { readDesktopGroup } = await import("../lib/desktop-replica/projections.ts");
const { desktopBlob } = await import("../lib/desktop-replica/source.ts");
hooks.deregister();

test("note, memory and project groups retain their display records without account-wide reads", async () => {
  const [note] = await readDesktopGroup(a, "note", "n");
  assert.equal(note?.payload.preview, "Hello world");
  assert.deepEqual(await readDesktopGroup(b, "note", "n"), []);
  assert.equal((await readDesktopGroup(a, "memory", ""))[0]?.id, "a");
  assert.deepEqual(await readDesktopGroup(a, "memory", "n"), []);

  const project = await readDesktopGroup(a, "project", "p");
  assert.deepEqual(project.map(row => [row.kind, row.id]), [
    ["project", "p"], ["project-workspace", "p"], ["project-code", "p"], ["project-file", "p:linked"],
  ]);
  assert.equal(project[3]?.payload.content, "abc");
  assert.deepEqual(await readDesktopGroup(b, "project", "p"), []);
  assert.deepEqual(fixture.reads, [`get:${objectPath}`]);
  fixture.miscompare = true;
  await assert.rejects(readDesktopGroup(a, "project", "p"), /did not match the catalog/);
  fixture.miscompare = false;
  fixture.missing = true;
  const missing = await readDesktopGroup(a, "project", "p");
  assert.deepEqual(missing.map(row => row.kind), ["project", "project-workspace", "project-code", "project-file"]);
  assert.equal(missing[3]?.availability, "missingSource");
  assert.equal(missing[3]?.payload.content, undefined);
  assert.deepEqual(missing[1]?.payload.artifacts, project[1]?.payload.artifacts);
  fixture.missing = false;
  fixture.reads.length = 0;
});

test("artifact authorization, stable byte references, and missing versus transient storage", async () => {
  assert.deepEqual(await readDesktopGroup(b, "artifact", objectPath), []);
  assert.deepEqual(await readDesktopGroup(a, "artifact", `${objectPath}?other`), []);
  assert.deepEqual(await readDesktopGroup(a, "artifact", `${objectPath}/%2E%2E`), []);
  assert.deepEqual(fixture.reads, []);

  const [file] = await readDesktopGroup(a, "artifact", objectPath);
  assert.equal(file?.id, objectPath);
  assert.equal(file.payload.basename, "readme.md");
  assert.deepEqual(file.blobs, [{ id: `file:${objectPath}`, revision: digest, digest, size: 3 }]);
  assert.deepEqual(fixture.reads, []);
  assert.equal(Buffer.from((await desktopBlob(a, `file:${objectPath}`, digest))!.bytes!).toString(), "abc");
  assert.equal(await desktopBlob(b, `file:${objectPath}`, digest), null);

  fixture.reads.length = 0;
  fixture.large = true;
  const [large] = await readDesktopGroup(a, "artifact", objectPath);
  assert.equal(large?.availability, "onlineOnly");
  assert.equal(large.blobs, undefined);
  assert.deepEqual(fixture.reads, []);
  fixture.large = false;
  fixture.missing = true;
  const [missing] = await readDesktopGroup(a, "artifact", objectPath);
  assert.equal(missing?.availability, "missingSource");
  assert.equal(missing?.payload.size, undefined);
  assert.deepEqual(await readDesktopGroup(a, "artifact", objectPath + "/no-link"), []);
  fixture.missing = false;
  fixture.deleted = true;
  assert.deepEqual(await readDesktopGroup(a, "artifact", objectPath), []);
  assert.equal(await desktopBlob(a, `file:${objectPath}`, digest), null);
  fixture.deleted = false;
  fixture.fail = true;
  await assert.rejects(readDesktopGroup(a, "artifact", objectPath), /catalog unavailable/);
  fixture.fail = false;
  assert.deepEqual(fixture.reads, []);
});

test("chat and attachment projections use owner-scoped PostgreSQL reads", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async t => {
  const socket = mkdtempSync("/tmp/pearl-desktop-bodies-");
  const data = `${socket}/data`;
  let started = false;
  let pool: Pool | undefined;
  const env = ["DATABASE_URL", "PEARL_CHAT_ARCHIVE_SERVER", "PEARL_CHAT_ARCHIVE_READS"] as const;
  const before = Object.fromEntries(env.map(key => [key, process.env[key]]));
  t.after(async () => {
    try { await pool?.end(); } finally {
      if (started) execFileSync("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
      rmSync(socket, { recursive: true, force: true });
      for (const key of env) {
        if (before[key] === undefined) delete process.env[key];
        else process.env[key] = before[key];
      }
    }
  });
  execFileSync("initdb", [
    "-D", data, "-U", "tester", "-A", "trust", "--no-sync", "--locale=C", "-E", "UTF8", "--wal-segsize=1",
  ]);
  execFileSync("pg_ctl", ["-D", data, "-l", `${socket}/log`, "-o", `-k ${socket} -h ''`, "-w", "start"]);
  started = true;
  process.env.DATABASE_URL = `postgresql://tester@localhost:5432/postgres?host=${encodeURIComponent(socket)}`;
  process.env.PEARL_CHAT_ARCHIVE_SERVER = process.env.PEARL_CHAT_ARCHIVE_READS = "1";
  const { getDb } = await import("../lib/db/client.ts");
  const { sampleQueries } = await import("../lib/observability/query-sample.ts");
  pool = (getDb() as unknown as { $client: Pool }).$client;
  assert.equal((await pool.query("show unix_socket_directories")).rows[0].unix_socket_directories, socket);
  await pool.query(`
    create table custom_agent (id text, user_id text, name text, accent text, mark_shape text,
      mark_talk text, mark_brows text, mark_gaze text, instructions text);
    create table pearl_automation (user_id text, last_chat_id text);
    create table feed_action_card (user_id text, chat_id text, source text);
    create table chat (id text primary key, user_id text, title text default 'Test', updated_at timestamp default now(),
      last_read_at timestamp default now(), kind text default 'chat', eve_only boolean default false, project_id text,
      goal_id text, remote_agent_id text, builtin_specialist_key text, work_mode text default 'auto',
      pending_user_message text, pending_user_message_created_at timestamp, spoken_turns jsonb default '[]',
      quick_turns jsonb default '[]', custom_agent_id text, eve_session jsonb, automation_hidden boolean default false);
    create table chat_event (chat_id text, event_index int, event jsonb, created_at timestamp default now());
    create unique index chat_event_chat_index on chat_event (chat_id, event_index);
    create table chat_archive_display (chat_id text, sequence bigint, source_key text, session_id text,
      line int, slot int, legacy_index int, occurred_at timestamptz, turn_id text, fact jsonb, outcome text);
    create table agent_attachment (id text, user_id text, name text, media_type text, byte_length int,
      blob_url text, created_at timestamptz default now(), desktop_blob_state text, desktop_blob_digest text);
    insert into chat(id, user_id, eve_session) values
      ('thread', 'a', '{"sessionId":"session","streamIndex":100,"inbox":"writer-only","_archiveStart":0}'),
      ('hidden', 'a', null), ('other', 'b', null);
    update chat set automation_hidden = true where id = 'hidden';
    insert into chat_event(chat_id,event_index,event)
      select 'thread', i, jsonb_build_object('type', 'turn.started', 'meta', jsonb_build_object(
        'position', jsonb_build_object('line', i, 'index', 0), 'endOfLine', true))
      from generate_series(0, 100) i;
    update chat_event set event = event || '{"type":"content.completed","data":{"kind":"text","phase":"reply","value":"First legacy reply"}}'
      where chat_id = 'thread' and event_index = 0;
    insert into chat_archive_display(chat_id, sequence, source_key, occurred_at, fact)
      select 'thread', 500-i, 'message:' || i, now() + make_interval(secs => i),
        jsonb_build_object('kind', 'message', 'role', 'assistant', 'text', 'Text ' || i, 'references', '[]'::jsonb)
      from generate_series(1, 257) i;
    insert into agent_attachment(id,user_id,name,media_type,byte_length,blob_url) values
      ('archived','a','test.txt','text/plain',3,'https://fixture.private.blob.vercel-storage.com/attachments/a/test.txt'),
      ('unarchived','a','test.txt','text/plain',3,null),
      ('bad-path','a','test.txt','text/plain',3,'https://fixture.private.blob.vercel-storage.com/attachments/b/test.txt');
    update agent_attachment set desktop_blob_state='available', desktop_blob_digest='${digest}'
      where id in ('archived', 'bad-path');
  `);
  assert.deepEqual(await readDesktopGroup(a, "chat", "hidden"), []);
  assert.deepEqual(await readDesktopGroup(a, "chat", "other"), []);
  if (process.env.PEARL_TEST_SYNC_SCALE === "1") {
    // Incident-shaped test: 425 visible chats and ~230k events. Populate
    // unrelated conversations with ordinary, distinct payloads.
    await pool.query(`
      INSERT INTO chat(id,user_id) SELECT 'scale-' || n, 'a' FROM generate_series(1,424) n;
      INSERT INTO chat_event(chat_id,event_index,event)
      SELECT 'scale-' || n, e, jsonb_build_object('type','content.completed','data',
        jsonb_build_object('kind','text','value','Test message ' || e))
      FROM generate_series(1,424) n CROSS JOIN generate_series(0,541) e;
      ANALYZE chat_event;
    `);
    const body = await pool.query<{ rows: string; bytes: string }>(`
      SELECT count(*)::text AS rows, sum(octet_length(event::text))::text AS bytes
      FROM chat_event JOIN chat ON chat.id = chat_event.chat_id WHERE user_id = 'a' AND NOT automation_hidden
    `);
    assert.equal(Number(body.rows[0]?.rows), 229_909);
    const one = await sampleQueries(() => readDesktopGroup(a, "chat", "thread"));
    assert.ok(one.sample.rows < 400, JSON.stringify(one.sample));
    assert.ok(one.sample.estimatedResultBytes < Number(body.rows[0]?.bytes) / 20);
  }
  const records = await readDesktopGroup(a, "chat", "thread");
  const detail = records.find(row => row.kind === "chat-detail")!.payload;
  assert.deepEqual(Object.keys(detail.session as object).sort(), ["sessionId", "streamIndex"]);
  assert.ok(!JSON.stringify(records).includes("writer-only"));
  const archives = records.filter(record => record.kind === "chat-archive");
  assert.equal(archives.length, 1);
  assert.equal(archives[0]?.id, "thread:head");
  assert.equal(detail.archiveBefore, archives[0]?.payload.nextBefore);
  assert.equal((detail.transcript as { text: string }[]).at(-1)?.text, "Text 257");
  const [history] = await readDesktopGroup(a, "chat-archive-range", "thread:256");
  assert.equal(history?.id, "thread:range:256");
  assert.equal((history?.payload.entries as unknown[])?.length, 64);
  const [legacy] = await readDesktopGroup(a, "chat-event-range", "thread:0");
  assert.equal(legacy?.id, "thread:range:256");
  assert.match(legacy?.text ?? "", /First legacy reply/);
  assert.equal(records.some(row => row.kind === "chat-events"), false);

  await pool.query(`
    update chat set quick_turns = jsonb_build_array(jsonb_build_object(
      'id', 'large', 'role', 'assistant', 'text', repeat('x', 2000000))) where id = 'thread';
    update chat_archive_display set fact = jsonb_set(fact, '{text}', to_jsonb(repeat('y', 2000000)))
      where source_key = 'message:257';
  `);
  const oversized = await readDesktopGroup(a, "chat", "thread");
  assert.ok(oversized.every(item => Buffer.byteLength(JSON.stringify(item)) <= 1_500_000));
  const display = oversized.find(item => item.kind === "chat-detail")?.payload;
  assert.deepEqual(display?.events, []);
  assert.match((display?.quickTurns as { text: string }[])[0]!.text, /^x+…$/);

  assert.deepEqual(await readDesktopGroup(b, "attachment", "archived"), []);
  const [archived] = await readDesktopGroup(a, "attachment", "archived");
  assert.equal(archived?.blobs?.[0]?.id, "attachment:archived");
  assert.ok(!JSON.stringify(archived).includes("blob.vercel-storage.com"));
  fixture.reads.length = 0;
  for (const id of ["unarchived", "bad-path"]) {
    const [existing] = await readDesktopGroup(a, "attachment", id);
    assert.equal(existing?.availability, "missingSource");
  }
  assert.deepEqual(fixture.reads, []);
});
