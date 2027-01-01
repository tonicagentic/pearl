import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { Pool } from "pg";
import { getDb } from "../lib/db/client.ts";
import { user, wikiUserKey } from "../lib/db/schema.ts";
import type { DesktopRecord } from "../lib/desktop-replica/source.ts";

// PEARL_TEST_POSTGRES=1 node --import ./scripts/register-at-alias.mjs --test tests/desktop-replica.test.ts
test("desktop replica with private PostgreSQL", { skip: process.env.PEARL_TEST_POSTGRES !== "1" }, async t => {
  const socket = mkdtempSync("/tmp/pearl-desktop-test-");
  const data = `${socket}/data`;
  let pool: Pool | undefined;
  let started = false;
  const env = ["DATABASE_URL", "WIKI_MASTER_KEY", "USER_DATA_ACTIVE_KEY_ID", "EVE_MEMORY_BLOB_STORE_ID",
    "EVE_MEMORY_BLOB_READ_WRITE_TOKEN", "VERCEL_ENV", "PEARL_DESKTOP_SYNC_LEGACY", "PEARL_DESKTOP_SYNC_V2"] as const;
  const previous = Object.fromEntries(env.map(key => [key, process.env[key]]));
  t.after(async () => {
    try { await pool?.end(); } finally {
      if (started) execFileSync("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
      rmSync(socket, { recursive: true, force: true });
      for (const key of env) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
  });
  execFileSync("initdb", ["-D", data, "-U", "tester", "-A", "trust", "--no-sync", "--locale=C", "-E", "UTF8"]);
  execFileSync("pg_ctl", ["-D", data, "-l", `${socket}/log`, "-o", `-k ${socket} -h ''`, "-w", "start"]);
  started = true;
  process.env.DATABASE_URL = `postgresql://tester@localhost:5432/postgres?host=${encodeURIComponent(socket)}`;
  delete process.env.EVE_MEMORY_BLOB_STORE_ID;
  delete process.env.EVE_MEMORY_BLOB_READ_WRITE_TOKEN;
  delete process.env.USER_DATA_ACTIVE_KEY_ID;
  process.env.WIKI_MASTER_KEY = randomBytes(32).toString("hex");
  pool = (getDb() as unknown as { $client: Pool }).$client;
  assert.equal((await pool.query("SHOW unix_socket_directories")).rows[0].unix_socket_directories, socket);
  const { generateDrizzleJson, generateMigration } = await import("drizzle-kit/api");
  const empty = generateDrizzleJson({});
  await pool.query((await generateMigration(empty, generateDrizzleJson({ user, wikiUserKey }, empty.id))).join("\n"));
  for (const file of ["0089_pearl_memory.sql", "0110_desktop_replica.sql"]) {
    await pool.query(readFileSync(`lib/db/migrations/${file}`, "utf8"));
  }
  await pool.query(`INSERT INTO "user"(id,name,email) VALUES ('a','a','a@test'), ('b','b','b@test')`);

  const memoryPath = new URL("../lib/desktop-replica/memory.ts", import.meta.url).href;
  const sources: Record<string, string> = {
    "@/lib/setup": `export const getSetupStatus = () => ({ appReady: true, authMode: "email", storageMode: "database" })`,
    "@/lib/session": `export const getServerViewer = (_, headers) => {
      const token = headers.get("authorization");
      if (token === "Bearer a" || token === "Bearer b") return { id: token.slice(-1) };
      return token === "Bearer anonymous" ? { id: "guest", isAnonymous: true } : null;
    }`,
    "@/lib/desktop-replica/source": `
      export { desktopMemoryRecords as readDesktopContent } from ${JSON.stringify(memoryPath)};
      export async function desktopBlob(scope, id, revision) {
        if (scope.accountId !== "a" || id !== "file:fixture" || revision !== "${"a".repeat(64)}") return null;
        return { bytes: new Uint8Array([0, 1, 2]) };
      }`,
  };
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (Object.hasOwn(sources, name)) return { shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent(sources[name]!)}` };
      return next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const { GET, POST } = await import("../app/api/desktop-sync/route.ts");
  const { GET: blob } = await import("../app/api/desktop-sync/blob/route.ts");
  const request = (account?: string, cursor?: string, op?: unknown, path = "desktop-sync") =>
    new Request(`http://localhost/api/${path}${cursor ?? ""}`, {
      method: op ? "POST" : "GET",
      headers: account ? { authorization: `Bearer ${account}` } : {},
      body: op ? JSON.stringify({ operations: [op] }) : undefined,
    });
  const { desktopPage } = await import("../lib/desktop-replica/checkpoints.ts");
  const pageRecords: DesktopRecord[] = Array.from({ length: 60 }, (_, i) =>
    ({ kind: "project", id: String(i), revision: "r1", payload: {} }));
  const pageOne = await desktopPage("a", null, async () => pageRecords);
  assert.equal(pageOne.hasMore, true);
  assert.equal(pageOne.snapshotComplete, false);
  assert.equal(pageOne.changes.length, 24);
  const pageTwo = await desktopPage("a", pageOne.cursor, async () => pageRecords);
  assert.equal(pageTwo.changes[0]?.id, "24");
  assert.deepEqual(await desktopPage("a", pageOne.cursor, async () => pageRecords), pageTwo);
  const pageThree = await desktopPage("a", pageTwo.cursor, async () => pageRecords);
  assert.equal(pageThree.snapshotComplete, true);
  const delta = await desktopPage("a", pageThree.cursor, async () => pageRecords.slice(1));
  assert.deepEqual(delta.removed, [{ kind: "project", id: "0", revision: "r1", revoked: true }]);

  assert.equal((await GET(request())).status, 401);
  assert.equal((await GET(request("anonymous"))).status, 401);
  process.env.VERCEL_ENV = "production";
  delete process.env.PEARL_DESKTOP_SYNC_LEGACY;
  delete process.env.PEARL_DESKTOP_SYNC_V2;
  for (const protocol of ["", "&version=2"]) {
    const paused = await GET(request("a", `?cursor=unchanged${protocol}`));
    assert.equal(paused.status, 503);
    assert.equal(paused.headers.get("retry-after"), "300");
    assert.equal((await paused.json()).code, "desktop_sync_paused");
  }
  process.env.VERCEL_ENV = "development";
  const file = (account: string) => request(account, `?id=file:fixture&revision=${"a".repeat(64)}`, undefined, "desktop-sync/blob");
  assert.deepEqual(new Uint8Array(await (await blob(file("a"))).arrayBuffer()), new Uint8Array([0, 1, 2]));
  assert.equal((await blob(file("b"))).status, 404);
  const initial = await (await GET(request("a"))).json();
  assert.equal((await GET(request("b", `?cursor=${initial.cursor}`))).status, 410);
  assert.equal((await GET(request("a", "?cursor=not-a-cursor"))).status, 410);
  const create = { mutationId: randomUUID(), id: randomUUID(), kind: "memory", baseRevision: null,
    delete: false, payload: { content: "Prefer short answers for meeting notes." } };
  const push = async (op: unknown, account = "a") => {
    const response = await POST(request(account, undefined, op));
    const payload = await response.json();
    assert.equal(response.status, 200, payload.error);
    return payload.outcomes[0];
  };
  const [created, retried] = await Promise.all([push(create), push(create)]);
  assert.equal(created.status, "applied");
  assert.deepEqual(created, retried);
  assert.equal(created.record.id, create.id);
  const facts = await pool.query("SELECT ciphertext FROM memory_fact");
  assert.equal(facts.rowCount, 1);
  assert.match(facts.rows[0].ciphertext, /^enc:v1:/);
  const added = await (await GET(request("a", `?cursor=${initial.cursor}`))).json();
  assert.deepEqual(added.changes, [created.record]);
  assert.deepEqual((await (await GET(request("b"))).json()).changes, []);
  const edit = { ...create, mutationId: randomUUID(), baseRevision: created.record.revision,
    payload: { content: "Prefer bullet points for meeting notes." } };
  assert.equal((await push(edit, "b")).status, "conflict");
  const updated = await push(edit);
  assert.equal(updated.status, "applied");
  const stale = await push({ ...edit, mutationId: randomUUID() });
  assert.equal(stale.status, "conflict");
  assert.deepEqual(stale.record, updated.record);
  const remove = { ...edit, mutationId: randomUUID(), baseRevision: updated.record.revision, delete: true };
  const removed = await push(remove);
  assert.equal(removed.record.deleted, true);
  assert.deepEqual(await push(remove), removed);
  const after = await (await GET(request("a", `?cursor=${added.cursor}`))).json();
  assert.deepEqual(after.removed, [{ kind: "memory", id: create.id, revision: "1", revoked: false }]);
  assert.equal((await push(create)).status, "conflict");
});
