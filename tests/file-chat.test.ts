import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { beginFileTurn, completeFileTurn, fileHistory, fileTurnHistory, workOnFile } from "../lib/db/file-chat.ts";
import { applyFileEdits, checkFileContent, checkFileVersion } from "../lib/library/file-edit.ts";
import { readEditableFile } from "../lib/library/editable-file.ts";
import { chatPostgres } from "./fixtures/chat-postgres.ts";

test("file replacements are exact, ordered, bounded and non-ambiguous", () => {
  const replace = (text: string, find: string, value: string) =>
    applyFileEdits(text, [{ find, replace: value }], "artifact");
  assert.equal(replace("", "", "$1"), "$1");
  assert.equal(replace("A\r\nB", "B", "C"), "A\r\nC");
  assert.throws(() => replace("abc", "", "abc"), /ambiguous/);
  assert.throws(() => replace("aaa", "aa", "x"), /ambiguous/);
  assert.throws(() => replace("abc", "a", "\0"), /UTF-8/);
  assert.throws(() => checkFileContent("note", "a".repeat(200001)), /200,000/);
  assert.throws(() => checkFileContent("artifact", "a".repeat(202001)), /202,000/);
  assert.throws(() => checkFileVersion({ content: "", version: "new", updatedAt: "" }, "old"), /changed/);
});

test("a file conversation is scoped by owner, file and session, with one reversible edit per turn", async (t) => {
  const pool = await chatPostgres(t);
  await pool.query(`
    CREATE TABLE "user"(id text PRIMARY KEY);
    CREATE TABLE wiki_user_key(user_id text PRIMARY KEY, data_key_ciphertext text, key_id text,
      created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now());
    CREATE TABLE project(id text PRIMARY KEY, name text);
    CREATE TABLE project_note(id text PRIMARY KEY, user_id text REFERENCES "user"(id) ON DELETE CASCADE,
      project_id text, goal_id text, title text, markdown text,
      created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now());
    INSERT INTO "user" VALUES ('a'), ('b');
    INSERT INTO project_note(id, user_id, title, markdown) VALUES ('doc','a','Trip','Boulder'), ('other','a','Trip','Boulder');
  `);
  await pool.query(readFileSync(new URL("../lib/db/migrations/0104_file_chat.sql", import.meta.url), "utf8"));
  const target = { kind: "note", fileId: "doc" } as const;
  const start = { sessionId: "session", message: "Add the state", content: "Boulder" };
  const read = () => readEditableFile("a", target);
  await assert.rejects(beginFileTurn("b", target, start), { status: 404 });
  await assert.rejects(beginFileTurn("a", target, { ...start, content: "unsynced" }), { status: 409 });
  const { turnId } = await beginFileTurn("a", target, start);
  await assert.rejects(workOnFile("b", "session", turnId, { offset: 0 }), { status: 409 });
  await assert.rejects(workOnFile("a", "other", turnId, { offset: 0 }), { status: 409 });
  const edit = (find: string, replace: string) =>
    workOnFile("a", "session", turnId, { offset: 0, edits: [{ find, replace }] });
  await edit("Boulder", "Boulder, Colorado");
  await edit("Colorado", "CO");
  assert.equal((await read()).content, "Boulder");
  const finish = { action: "finish", turnId, content: "Boulder", reply: "Added the state." } as const;
  await assert.rejects(completeFileTurn("a", { ...target, fileId: "other" }, finish), { status: 404 });
  const result = await completeFileTurn("a", target, finish);
  assert.equal(result.change?.content, "Boulder, CO");
  assert.ok(result.turns[0]?.canUndo);
  assert.deepEqual(await completeFileTurn("a", target, finish), result);
  assert.deepEqual(await fileHistory("b", target), []);
  assert.deepEqual(await fileHistory("a", { ...target, fileId: "other" }), []);
  await assert.rejects(edit("CO", "Colorado"), { status: 409 });
  const question = await beginFileTurn("a", target, {
    sessionId: "question", message: "Which state?", content: "Boulder, CO",
  });
  assert.deepEqual((await fileTurnHistory("a", "question", question.turnId)).map(row => row.text),
    [start.message, finish.reply]);
  const answer = await completeFileTurn("a", target, { ...question, action: "finish", content: "Boulder, CO", reply: "Colorado" });
  assert.equal(answer.change, undefined);
  const undo = { action: "undo", turnId, content: "Boulder, CO" } as const;
  await assert.rejects(completeFileTurn("a", target, { ...undo, content: "typing" }), { status: 409 });
  const restored = await completeFileTurn("a", target, undo);
  assert.equal(restored.change?.content, "Boulder");
  assert.ok(restored.turns[0]?.undone);
  const stale = await beginFileTurn("a", target, { ...start, sessionId: "stale" });
  await workOnFile("a", "stale", stale.turnId, { offset: 0, edits: [{ find: "Boulder", replace: "Denver" }] });
  await pool.query("UPDATE project_note SET updated_at = now() + interval '1 second', markdown = 'local' WHERE id='doc'");
  await assert.rejects(completeFileTurn("a", target, { ...finish, ...stale }), { status: 409 });
  assert.equal((await read()).content, "local");
  await pool.query("DELETE FROM project_note WHERE id='doc'");
  assert.deepEqual(await fileHistory("a", target), []);
});
