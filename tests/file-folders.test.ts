import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { artifactsPrefix } from "../agent/lib/artifacts.ts";
import {
  changeFileFolders,
  deleteArtifactPlacement,
  listFileFolders,
} from "../lib/db/file-folders.ts";
import type { FileFolderChange } from "../lib/library/file-folders.ts";
import { chatPostgres } from "./fixtures/chat-postgres.ts";

test("Files is an owner-scoped tree, independent of document and Blob storage", async (t) => {
  const pool = await chatPostgres(t);
  await pool.query(`
    CREATE TABLE "user"(id text PRIMARY KEY);
    CREATE TABLE project_note(id text PRIMARY KEY, user_id text REFERENCES "user"(id) ON DELETE CASCADE);
    INSERT INTO "user" VALUES ('a'), ('b');
    INSERT INTO project_note VALUES ('doc', 'a'), ('other', 'b');
  `);
  await pool.query(readFileSync(new URL("../lib/db/migrations/0103_file_folders.sql", import.meta.url), "utf8"));
  const path = `${artifactsPrefix({ principalType: "user", principalId: "a" })}uploads/x/file.pdf`;
  const lookup = t.mock.fn(async (pathname: string) => ({ pathname }));
  const write = (change: FileFolderChange, user = "a") =>
    changeFileFolders(user, change, lookup as Parameters<typeof changeFileFolders>[2]);
  const create = (id: string, parentId: string | null = null, user = "a") =>
    write({ action: "create", id, name: id, parentId }, user);
  const move = (id: string, parentId: string | null) =>
    write({ action: "move", kind: "folder", id, parentId });
  const remove = (id: string) => write({ action: "remove", id });
  const place = (id: string, parentId: string | null, kind: "note" | "artifact" = "note") =>
    write({ action: "move", kind, id, parentId });
  assert.deepEqual(await listFileFolders("a"), { folders: [], placements: [] });
  await create("their-folder", null, "b");
  await create("parent");
  await create("child", "parent");
  await write({ action: "rename", id: "child", name: "renamed" });
  await create("child", "parent");
  assert.equal((await listFileFolders("a")).folders.find((row) => row.id === "child")?.name, "renamed");
  await assert.rejects(create("bad", "their-folder"), { status: 404 });
  await assert.rejects(move("their-folder", "parent"), { status: 404 });
  await assert.rejects(move("child", "their-folder"), { status: 404 });
  await assert.rejects(place("doc", "their-folder"), { status: 404 });
  await assert.rejects(place("other", "parent"), { status: 404 });
  await place(path, "parent", "artifact");
  await assert.rejects(
    write({ action: "move", kind: "artifact", id: path, parentId: "their-folder" }, "b"),
    { status: 404 },
  );
  assert.equal(lookup.mock.callCount(), 1);
  await assert.rejects(remove("parent"), { status: 409 });
  await assert.rejects(move("parent", "child"), { status: 409 });
  await assert.rejects(move("parent", "parent"), { status: 409 });
  await place("doc", "child");
  await assert.rejects(remove("child"), { status: 409 });
  await place("doc", "parent");
  assert.equal((await listFileFolders("a")).placements.length, 2);
  await place("doc", null);
  assert.deepEqual((await listFileFolders("a")).placements, [
    { kind: "artifact", id: path, folderId: "parent" },
  ]);
  await place("doc", "child");
  await pool.query("DELETE FROM project_note WHERE id = 'doc'");
  await remove("child");
  await assert.rejects(remove("parent"), { status: 409 });
  await deleteArtifactPlacement("a", path);
  await remove("parent");
  await remove("parent");
  assert.deepEqual(await listFileFolders("a"), { folders: [], placements: [] });

  // Hold the first update open until the inverse move has begun on another connection.
  await create("x");
  await create("y");
  const first = await pool.connect();
  try {
    await first.query("BEGIN");
    await first.query("UPDATE file_folder SET parent_id = 'y' WHERE user_id = 'a' AND id = 'x'");
    const inverse = assert.rejects(move("y", "x"), { status: 409 });
    const deadline = Date.now() + 3000;
    let blocked = false;
    while (!blocked && Date.now() < deadline) {
      const waiting = await first.query("SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted");
      blocked = waiting.rows.length > 0;
    }
    await first.query("COMMIT");
    await inverse;
    assert.ok(blocked, "the second move must wait for the first transaction");
  } finally {
    await first.query("ROLLBACK");
    first.release();
  }
  await place(path, "x", "artifact");
  await pool.query(`DELETE FROM "user" WHERE id = 'a'`);
  assert.deepEqual(await listFileFolders("a"), { folders: [], placements: [] });
  assert.equal((await listFileFolders("b")).folders.length, 1);
});
