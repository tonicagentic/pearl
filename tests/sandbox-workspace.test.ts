import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { posix } from "node:path";
import { after, test } from "node:test";
import { drizzle } from "drizzle-orm/pg-proxy";
import { InMemoryFs } from "just-bash";
import { readFile as nativeRead } from "eve/tools/read_file";
import { artifactKey } from "../agent/lib/artifacts.ts";

// Run the installed eve executors, including their real read/stale-write state.
// eve has no public test harness for a single tool's execution context.
const { ContextContainer, contextStorage } = await import(
  new URL("../../context/container.js", import.meta.resolve("eve/context")).href
);
const stub = `data:text/javascript,${encodeURIComponent(`
  export let db, get;
  export const isDatabaseConfigured = () => true;
  export function configure(database, fetchBlob) { db = database; get = fetchBlob; }
  export const persistAgentFile = async () => ({ persisted: true });
  export const artifactObjectPath = async (_userId, pathname) => pathname;
`)}`;
const mocked = new Set(["@/lib/db/client", "@vercel/blob", "@/lib/agent/persist-agent-file", "@/lib/library/artifact-catalog"]);
const hooks = registerHooks({
  resolve(name, context, next) {
    return mocked.has(name) ? { shortCircuit: true, url: stub } : next(name, context);
  },
});
const previousStore = process.env.BLOB_STORE_ID;
process.env.BLOB_STORE_ID = "mock";
after(() => {
  hooks.deregister();
  if (previousStore === undefined) delete process.env.BLOB_STORE_ID;
  else process.env.BLOB_STORE_ID = previousStore;
});
const { configure } = await import(stub);
const { default: open, environment } = await import("../agent/sandbox.ts");
const { default: read } = await import("../agent/tools/read_file.ts");
const { default: write } = await import("../agent/tools/write_file.ts");
const { default: edit } = await import("../agent/tools/edit_file.ts");
const { default: restore } = await import("../agent/tools/restore_artifact.ts");
const { turnClientIntent } = await import("../agent/lib/turn-context.ts");
const user = { principalId: "owner", principalType: "user" };

function fixture() {
  const fs = new InMemoryFs();
  const resolvePath = (path: string) => posix.resolve("/workspace", path);
  const sandbox = {
    resolvePath,
    async readBinaryFile({ path }: { path: string }) {
      return (await fs.exists(resolvePath(path))) ? fs.readFileBuffer(resolvePath(path)) : null;
    },
    async readTextFile({ path }: { path: string }) {
      return (await fs.exists(resolvePath(path))) ? fs.readFile(resolvePath(path)) : null;
    },
    async writeBinaryFile({ path, content }: { path: string; content: Uint8Array }) {
      await fs.mkdir(posix.dirname(resolvePath(path)), { recursive: true });
      await fs.writeFile(resolvePath(path), content);
    },
    async writeTextFile({ path, content }: { path: string; content: string }) {
      await sandbox.writeBinaryFile({ path, content: Buffer.from(content) });
    },
  };
  const ctx = {
    session: { id: "session", auth: { current: user } },
    getSandbox: async () => sandbox,
  };
  const lookups: unknown[][] = [];
  const downloads: string[] = [];
  const storage = {
    linked: true,
    content: null as string | null,
    updatedAt: "2026-02-01 00:00:00",
    primary: null as string | null,
    body: null as Uint8Array | string | null,
    uploadedAt: "2026-01-01",
    beforeGet: async () => {},
  };
  configure(
    drizzle(async (_sql, params) => {
      lookups.push(params);
      const { linked, content, updatedAt, primary } = storage;
      return { rows: linked ? [[content, updatedAt, primary]] : [] };
    }),
    async (key: string, options: { access: string; useCache: boolean }) => {
      assert.equal(options.access, "private");
      assert.equal(options.useCache, false);
      downloads.push(key);
      await storage.beforeGet();
      if (storage.body === null) return null;
      return {
        statusCode: 200,
        stream: new Response(storage.body).body,
        blob: { uploadedAt: new Date(storage.uploadedAt) },
      };
    },
  );
  return { ctx, sandbox, storage, lookups, downloads };
}

function run(task: (fixture: ReturnType<typeof fixture>) => Promise<void>) {
  return contextStorage.run(new ContextContainer(), () => task(fixture()));
}

test("prewarm only opens just-bash; current user and chat are resolved on access", async t => {
  await run(async ({ ctx, sandbox, storage, lookups, downloads }) => {
    t.mock.method(environment, "open", async () => sandbox);
    assert.equal(await open({ get session() { throw new Error("prewarm auth read"); } }), sandbox);
    assert.deepEqual([lookups, downloads], [[], []]);
    storage.linked = false;
    await assert.rejects(read.execute({ filePath: "draft.md" }, ctx), /No chat linked/);
    assert.deepEqual(downloads, []);
    storage.linked = true;
    storage.body = "one\ntwo\nthree";
    const result = await read.execute({ filePath: "draft.md", offset: 2, limit: 1 }, ctx);
    assert.equal(result.content, "2: two");
    assert.equal(result.nextOffset, 3);
    assert.deepEqual(lookups.at(-1), ["/workspace/draft.md", "draft.md", "owner", "session", 1]);
    assert.deepEqual(downloads, [artifactKey(user, "draft.md")]);
  });
});

test("anonymous, non-workspace and eve-managed reads stay local", () =>
  run(async ({ ctx, lookups, downloads }) => {
    const anonymous = { ...ctx, session: { ...ctx.session, auth: { current: null } } };
    await assert.rejects(read.execute({ filePath: "draft.md" }, anonymous), /File not found/);
    for (const filePath of ["/tmp/test", ".eve/attachments/a.pdf", "bad%2fpath"]) {
      await assert.rejects(read.execute({ filePath }, ctx), /File not found/);
    }
    assert.deepEqual([lookups, downloads], [[], []]);
  }));

test("temporary file tools only use the session workspace", () =>
  run(async ({ ctx, lookups, downloads }) => {
    turnClientIntent.update(current => ({ ...current, ephemeral: true }));
    const filePath = "temporary.md";
    const created = await write.execute({ filePath, content: "draft" }, ctx);
    assert.equal(created.persisted, false);
    const edited = await edit.execute({ filePath, oldText: "draft", newText: "new" }, ctx);
    assert.equal(edited.persisted, false);
    assert.equal((await read.execute({ filePath }, ctx)).content, "1: new");
    assert.deepEqual([lookups, downloads], [[], []]);
  }));

test("password sign-in uses scoped Blob without requiring a database chat", () =>
  run(async ({ ctx, storage, lookups, downloads }) => {
    const auth = { current: { ...user, authenticator: "password" } };
    const browser = { ...ctx, session: { ...ctx.session, auth } };
    storage.body = "saved";
    const filePath = "note.md";
    assert.equal((await read.execute({ filePath }, browser)).content, "1: saved");
    assert.deepEqual(lookups, []);
    assert.deepEqual(downloads, [artifactKey(user, filePath)]);
  }));

test("Blob and legacy text use the newer version; ties favor Blob", () =>
  run(async ({ ctx, storage }) => {
    storage.content = "";
    assert.equal((await read.execute({ filePath: "empty.md" }, ctx)).content, "");
    storage.content = "legacy";
    storage.body = "blob";
    assert.equal((await read.execute({ filePath: "draft.md" }, ctx)).content, "1: legacy");
    storage.uploadedAt = "2026-02-01T00:00:00Z";
    assert.equal((await read.execute({ filePath: "tie.md" }, ctx)).content, "1: blob");
    storage.beforeGet = async () => { throw new Error("offline"); };
    assert.equal((await read.execute({ filePath: "fallback.md" }, ctx)).content, "1: legacy");
  }));

test("binary restore retains bytes, nested paths and eve media output", () =>
  run(async ({ ctx, sandbox, storage, downloads }) => {
    storage.body = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
      "base64",
    );
    const filePath = "nested/photo.png";
    const result = await read.execute({ filePath }, ctx);
    assert.equal(result.file?.mediaType, "image/png");
    assert.equal(read.toModelOutput, nativeRead.toModelOutput);
    const pathname = `artifacts/${"a".repeat(64)}/${filePath}`;
    assert.equal((await restore.execute({ pathname, toPath: "copy.bin" }, ctx)).success, true);
    assert.deepEqual(Buffer.from(await sandbox.readBinaryFile({ path: "copy.bin" })), storage.body);
    assert.deepEqual(downloads, [artifactKey(user, filePath), artifactKey(user, filePath)]);
  }));

test("read before overwrite, exact edits, stale reads and brand new writes use eve semantics", () =>
  run(async ({ ctx, sandbox, storage, downloads }) => {
    const filePath = "essay.md";
    storage.body = "before";
    const replace = () => write.execute({ filePath, content: "after" }, ctx);
    await assert.rejects(replace(), /must read file/);
    const change = () => edit.execute({ filePath, oldText: "before", newText: "edited" }, ctx);
    await assert.rejects(change(), /must read file/);
    await read.execute({ filePath: "/workspace/essay.md" }, ctx);
    assert.equal((await change()).updated, true);
    assert.equal((await change()).updated, false);
    assert.equal((await replace()).existed, true);
    await sandbox.writeTextFile({ path: filePath, content: "new local edit" });
    await assert.rejects(replace(), /has been modified/);
    await restore.execute({ pathname: filePath }, ctx);
    assert.equal(await sandbox.readTextFile({ path: filePath }), "new local edit");
    assert.equal(downloads.length, 1);
    storage.body = null;
    assert.equal((await write.execute({ filePath: "new.md", content: "new" }, ctx)).existed, false);
  }));

test("parallel aliases hydrate once and a local write during download wins", () =>
  run(async ({ ctx, sandbox, storage, downloads }) => {
    storage.body = "older remote";
    storage.beforeGet = async () => sandbox.writeTextFile({ path: "file.md", content: "newer" });
    const results = await Promise.all(["file.md", "/workspace/file.md"].map(filePath =>
      read.execute({ filePath }, ctx)));
    assert.deepEqual(results.map(result => result.content), ["1: newer", "1: newer"]);
    assert.equal(downloads.length, 1);
  }));

test("parallel targeted edits use the same canonical path and preserve both spans", () =>
  run(async ({ ctx, storage, downloads }) => {
    storage.content = "one two";
    await read.execute({ filePath: "draft.md" }, ctx);
    const results = await Promise.all([
      edit.execute({ filePath: "draft.md", oldText: "one", newText: "1" }, ctx),
      edit.execute({ filePath: "/workspace/draft.md", oldText: "two", newText: "2" }, ctx),
    ]);
    assert.ok(results.every(result => result.updated));
    assert.equal((await read.execute({ filePath: "draft.md" }, ctx)).content, "1: 1 2");
    assert.equal(downloads.length, 1);
  }));

test("known missing primary and transient failures cannot become unchecked creates", () =>
  run(async ({ ctx, storage, sandbox }) => {
    const create = () => write.execute({ filePath: "draft.md", content: "overwrite" }, ctx);
    storage.primary = "stored";
    await assert.rejects(create(), /unavailable/);
    storage.primary = null;
    storage.beforeGet = async () => { throw new Error("offline"); };
    await assert.rejects(create(), /offline/);
    assert.equal(await sandbox.readTextFile({ path: "draft.md" }), null);
  }));
