import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import { artifactsPrefix } from "../agent/lib/artifacts.ts";
import { chatPostgres } from "./fixtures/chat-postgres.ts";

test("file chat commits and undoes private source edits with origin ETags", {
  skip: typeof mock.module !== "function",
}, async (t) => {
  const pool = await chatPostgres(t);
  await pool.query(`
    CREATE TABLE "user"(id text PRIMARY KEY);
    CREATE TABLE project_note(id text PRIMARY KEY, user_id text);
    CREATE TABLE wiki_user_key(user_id text PRIMARY KEY, data_key_ciphertext text, key_id text,
      created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now());
    INSERT INTO "user" VALUES ('alice'), ('bob');
  `);
  await pool.query(readFileSync(new URL("../lib/db/migrations/0104_file_chat.sql", import.meta.url), "utf8"));
  const path = artifactsPrefix({ principalId: "alice", principalType: "user" }) + "data.csv";
  const target = { kind: "artifact", fileId: path } as const;
  let content = "name,city\r\nA,Boulder";
  let version = 1;
  let race = false;
  class BlobPreconditionFailedError extends Error {}
  t.mock.module("@vercel/blob", { exports: {
    ...await import("@vercel/blob"),
    BlobPreconditionFailedError,
    async get(key: string, options: { useCache: boolean; access: string }) {
      assert.equal(key, path);
      assert.equal(options.access, "private");
      assert.equal(options.useCache, false);
      return {
        statusCode: 200, stream: new Response(content).body,
        blob: { size: content.length, etag: String(version), uploadedAt: new Date() },
      };
    },
    async put(key: string, value: string, options: { ifMatch: string; access: string }) {
      assert.equal(key, path);
      assert.equal(options.access, "private");
      if (race) {
        content = "newer version";
        version++;
      }
      if (options.ifMatch !== String(version)) throw new BlobPreconditionFailedError();
      content = value;
      return { etag: String(++version) };
    },
  } });
  const { beginFileTurn, workOnFile, completeFileTurn } = await import("../lib/db/file-chat.ts");
  const input = { sessionId: "one", message: "Update the city", content, selection: "Boulder" };
  await assert.rejects(beginFileTurn("bob", target, input), { status: 404 });
  await assert.rejects(beginFileTurn("alice", { ...target, fileId: path + ".pdf" }, input), { status: 404 });
  const { turnId } = await beginFileTurn("alice", target, input);
  const edit = { offset: 0, edits: [{ find: "Boulder", replace: "Denver" }] };
  const staged = await workOnFile("alice", "one", turnId, edit);
  assert.equal(staged.selectedText, "Boulder");
  assert.equal(content, input.content);
  const finish = { action: "finish", turnId, content, reply: "Updated the city." } as const;
  const result = await completeFileTurn("alice", target, finish);
  assert.equal(result.change?.version, "2");
  assert.equal(content, "name,city\r\nA,Denver");
  const restored = await completeFileTurn("alice", target, { action: "undo", turnId, content });
  assert.equal(restored.change?.version, "3");
  assert.equal(content, input.content);
  const next = await beginFileTurn("alice", target, { ...input, sessionId: "two" });
  await workOnFile("alice", "two", next.turnId, edit);
  race = true;
  await assert.rejects(completeFileTurn("alice", target, { ...finish, ...next }), { status: 409 });
  assert.equal(content, "newer version");
});
