import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import pg from "pg";

import { artifactsPrefix } from "../agent/lib/artifacts.ts";

const migrationDir = new URL("../lib/db/migrations/", import.meta.url);
const journal = JSON.parse(readFileSync(new URL("meta/_journal.json", migrationDir), "utf8")) as
  { entries: { tag: string; idx: number; when: number }[] };
const migration = "0117_desktop_artifact_catalog";

test("the artifact catalog is registered after the serving projection", () => {
  const index = journal.entries.findIndex(entry => entry.tag === migration);
  assert.ok(index > 0);
  assert.equal(journal.entries[index - 1].tag, "0116_desktop_replica_projection");
  assert.equal(journal.entries[index].idx, journal.entries[index - 1].idx + 1);
});

test("artifact publication, inventory, and reconciliation on private PostgreSQL", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async t => {
  const socket = mkdtempSync("/tmp/pearl-artifacts-");
  const data = `${socket}/data`;
  const pool = new pg.Pool({ host: socket, user: "tester", database: "postgres", statement_timeout: 8000 });
  let started = false;
  const previousUrl = process.env.DATABASE_URL;
  t.after(async () => {
    try { await pool.end(); } finally {
      if (started) execFileSync("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
      rmSync(socket, { recursive: true, force: true });
      if (previousUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousUrl;
    }
  });
  execFileSync("initdb", ["-D", data, "-U", "tester", "-A", "trust", "--no-sync", "--locale=C", "-E", "UTF8"]);
  execFileSync("pg_ctl", ["-D", data, "-l", `${socket}/log`, "-o", `-k ${socket} -h '' -p 5432`, "-w", "start"]);
  started = true;
  await pool.query("CREATE ROLE pearl_main_runtime");
  for (const { tag } of journal.entries) {
    if (tag === "0035_even_hellfire_club") continue; // same historical ALTER as 0034
    await pool.query(readFileSync(new URL(`${tag}.sql`, migrationDir), "utf8"));
    if (tag === migration) break;
  }
  await pool.query(`INSERT INTO "user"(id, name, email) VALUES ('a','a','a@test'), ('b','b','b@test');
    INSERT INTO project(id, user_id, name) VALUES ('p','a','Project');
    INSERT INTO agent_attachment(id,user_id,name,media_type,byte_length)
      VALUES ('lost','a','Unavailable','text/plain',1)`);
  assert.equal((await pool.query("SELECT has_table_privilege('pearl_main_runtime', 'desktop_artifact', 'INSERT') AS granted"))
    .rows[0].granted, true);

  const prefix = artifactsPrefix({ principalId: "a", principalType: "user" })!;
  const otherPrefix = artifactsPrefix({ principalId: "b", principalType: "user" })!;
  const objects = new Map<string, { bytes: Buffer; size: number; etag: string }>();
  const calls: string[] = [];
  let failList = false;
  let pauseUpload: (() => Promise<void>) | undefined;
  const seed = (path: string, text: string, size?: number) => {
    const bytes = Buffer.from(text);
    objects.set(path, { bytes, size: size ?? bytes.length, etag: `etag-${text}` });
  };
  const metadata = (pathname: string) => {
    const object = objects.get(pathname);
    return object ? { pathname, size: object.size, etag: object.etag, uploadedAt: new Date(0), contentType: "text/plain" } : null;
  };
  Object.assign(globalThis, { artifactFixture: {
    async head(path: string) { calls.push(`head:${path}`); return metadata(path); },
    async get(path: string, options?: { headers?: HeadersInit }) {
      calls.push(`get:${path}`);
      const blob = metadata(path);
      if (!blob) return null;
      // The SDK exposes Brotli's weak ETag and absent Content-Length, but
      // its response stream already yields the decompressed bytes.
      const identity = new Headers(options?.headers).get("accept-encoding") === "identity";
      return { statusCode: 200, blob: identity ? blob : { ...blob, size: 0, etag: `W/"${blob.etag}"` },
        stream: new Response(new Uint8Array(objects.get(path)!.bytes)).body };
    },
    async list({ prefix, cursor, limit }: { prefix: string; cursor?: string; limit: number }) {
      if (failList) throw new Error("temporary list failure");
      calls.push(`list:${prefix}`);
      const keys = [...objects.keys()].filter(key => key.startsWith(prefix) && key > (cursor ?? "")).sort();
      const page = keys.slice(0, limit);
      return { blobs: page.map(metadata), hasMore: keys.length > limit, cursor: page.at(-1) };
    },
    async put(path: string, body: Buffer, options: { access: string; allowOverwrite: boolean }) {
      assert.equal(options.access, "private");
      assert.equal(options.allowOverwrite, false);
      assert.ok(!objects.has(path));
      seed(path, body.toString());
      const pause = pauseUpload;
      pauseUpload = undefined;
      await pause?.();
      return { ...metadata(path), url: `https://fixture.private.blob.vercel-storage.com/${path}` };
    },
    async del(paths: string[]) { for (const path of paths) objects.delete(path); },
  } });
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "@vercel/blob") return { shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent(`
          const blob = globalThis.artifactFixture;
          export const { get, list, put, del } = blob;
          export class BlobNotFoundError extends Error {}
          export async function head(path) {
            const result = await blob.head(path);
            if (!result) throw new BlobNotFoundError();
            return result;
          }
          export const issueSignedToken = () => Promise.resolve("test");
          export const presignUrl = () => ({ presignedUrl: "https://fixture.invalid" });
        `)}` };
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  process.env.DATABASE_URL = `postgresql://tester@localhost:5432/postgres?host=${encodeURIComponent(socket)}`;
  const { getDb } = await import("../lib/db/client.ts");
  t.after(async () => (getDb() as unknown as { $client: InstanceType<typeof pg.Pool> }).$client.end());
  const {
    ArtifactConflict, artifactInventoryReady, catalogArtifact, collectRetiredArtifactObjects, deleteArtifact, writeArtifact,
  } = await import("../lib/library/artifact-catalog.ts");
  const { advanceArtifactInventory } = await import("../lib/desktop-replica/artifact-inventory.ts");
  const { desktopBlob } = await import("../lib/desktop-replica/source.ts");
  const scope = { accountId: "a", authMode: "email", headers: new Headers() };
  const userId = scope.accountId;

  const linked = `${prefix}linked.md`;
  const standalone = `${prefix}standalone.txt`;
  const missing = `${prefix}missing.md`;
  const large = `${prefix}large.bin`;
  const upload = `${prefix}uploads/fixture/inbox.txt`;
  seed(linked, "before");
  seed(standalone, "unlinked");
  seed(large, "large", 70_000_000);
  seed(`${otherPrefix}wrong.txt`, "other account");
  await pool.query(`INSERT INTO project_artifact (id, project_id, user_id, pathname, title)
    VALUES ('linked', 'p', 'a', $1, 'Linked'), ('missing', 'p', 'a', $2, 'Missing')`, [linked, missing]);
  failList = true;
  await assert.rejects(advanceArtifactInventory(scope), /temporary list failure/);
  assert.equal(await artifactInventoryReady(userId), false);
  failList = false;
  for (let i = 0; i < 40 && !await artifactInventoryReady(userId); i++) await advanceArtifactInventory(scope);
  assert.equal(await artifactInventoryReady(userId), true);
  assert.equal(await artifactInventoryReady("b"), false);
  assert.equal((await catalogArtifact(userId, large))?.state, "onlineOnly");
  assert.equal((await catalogArtifact(userId, missing))?.state, "missingSource");
  assert.equal((await catalogArtifact(userId, standalone))?.state, "available");
  assert.equal(await catalogArtifact("b", standalone), null);
  assert.ok(!calls.includes(`get:${large}`));
  assert.ok(!calls.includes(`list:${otherPrefix}`));
  assert.equal((await pool.query("SELECT desktop_blob_state FROM agent_attachment WHERE id='lost'"))
    .rows[0].desktop_blob_state, "missingSource");

  const original = (await catalogArtifact(userId, linked))!;
  assert.equal(Buffer.from((await desktopBlob(scope, `file:${linked}`, original.digest!))!.bytes!).toString(), "before");
  const value = await writeArtifact({ userId, pathname: linked, ifMatch: original.etag!, body: "edited",
    contentType: "text/markdown", project: { id: "p", linkId: "linked", title: "Renamed" } });
  const edited = (await catalogArtifact(userId, linked))!;
  assert.notEqual(edited.objectPath, linked);
  assert.equal(value.pathname, linked);
  assert.equal((await pool.query("SELECT title FROM project_artifact WHERE id = 'linked'")).rows[0].title, "Renamed");
  assert.equal((await pool.query(`SELECT kind FROM desktop_sync_change WHERE user_id = 'a' ORDER BY seq DESC LIMIT 3`)).rows
    .some(row => row.kind === "project"), true);
  assert.equal(await desktopBlob(scope, `file:${linked}`, original.digest!), null);
  assert.equal(Buffer.from((await desktopBlob(scope, `file:${linked}`, edited.digest!))!.bytes!).toString(), "edited");

  const input = { userId, pathname: upload, body: "upload", contentType: "text/plain", createOnly: true };
  const first = await writeArtifact(input);
  assert.equal((await writeArtifact(input)).etag, first.etag);
  let resume!: () => void;
  let uploaded!: () => void;
  const startedUpload = new Promise<void>(resolve => { uploaded = resolve; });
  pauseUpload = () => new Promise(resolve => { resume = resolve; uploaded(); });
  const stale = writeArtifact({ userId, pathname: linked, body: "stale", contentType: "text/plain", ifMatch: edited.etag! });
  await startedUpload;
  await deleteArtifact(userId, linked);
  resume();
  await assert.rejects(stale, ArtifactConflict);
  assert.equal(await desktopBlob(scope, `file:${linked}`, edited.digest!), null);
  await deleteArtifact(userId, upload);
  await assert.rejects(writeArtifact(input), ArtifactConflict);
  assert.equal((await catalogArtifact(userId, linked))?.state, "deleted");
  assert.equal((await pool.query(`SELECT count(*)::int AS count FROM project_artifact WHERE id='linked'`)).rows[0].count, 0);
  // A crash after allocating/uploading and a superseded revision are both
  // collectable; a ready catalog entry and inventory's missing object survive.
  await pool.query(`UPDATE desktop_artifact_object SET publish_until = now() - interval '1 minute',
    collect_after = now() - interval '1 minute' WHERE collect_after IS NOT NULL`);
  await collectRetiredArtifactObjects(userId);
  assert.ok(!objects.has(edited.objectPath!));
  assert.ok(!objects.has(linked));
  assert.ok(objects.has(standalone));
  assert.equal((await catalogArtifact(userId, missing))?.state, "missingSource");
});
