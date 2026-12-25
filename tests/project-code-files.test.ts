import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { codeFilesProgram, codeFilesQuery, codeFilesWrite } from "../lib/coder/project-code-files.ts";

test("Code file API enforces root IDs, relative paths and optimistic write versions", () => {
  const rootId = "40725bea-d31c-4600-8477-7ce034228917";
  assert.ok(codeFilesQuery.safeParse({ rootId, path: "", action: "list" }).success);
  for (const path of ["", "../secrets", "/tmp/file", ".git/config", ".env.local", "src\\file"]) {
    assert.equal(codeFilesQuery.safeParse({ rootId, path, action: "read" }).success, false);
  }
  assert.equal(codeFilesWrite.safeParse({ rootId, path: "test.ts", version: "xyz", text: "" }).success, false);
});

test("real files in two git roots remain independent across list, read, diff and save", async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "pearl-project-code-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const a = join(dir, "a");
  const b = join(dir, "b");
  const git = (cwd: string, ...args: string[]) => {
    const result = spawnSync("git", args, { cwd, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  for (const root of [a, b]) {
    await mkdir(root);
    git(root, "init", "--quiet");
    await writeFile(join(root, "test.txt"), `${root === a ? "first" : "second"}\n`);
    git(root, "add", "test.txt");
    git(root, "-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false",
      "commit", "--quiet", "-m", "Fixture");
  }
  await writeFile(join(a, ".env.local"), "secret");
  await symlink(b, join(a, "sibling"));

  const run = (root: string, action: string, path: string, patch: object = {}, kind = "repo") => {
    const result = spawnSync("python3", ["-I", "-c", codeFilesProgram, root, kind], {
      input: JSON.stringify({ action, path, ...patch }), encoding: "utf8",
    });
    return { status: result.status, error: result.stderr, data: result.stdout ? JSON.parse(result.stdout) : null };
  };
  const listing = run(a, "list", "");
  assert.equal(listing.status, 0, listing.error);
  assert.deepEqual(listing.data.entries, [{ name: "test.txt", isDirectory: false }]);
  assert.equal(run(a, "read", "sibling/test.txt").status, 4);
  assert.equal(run(a, "diff", "sibling/test.txt").status, 4);
  assert.equal(run(a, "read", "../b/test.txt").status, 4);

  const { data: read } = run(a, "read", "test.txt");
  assert.equal(read.text, "first\n");
  const saved = run(a, "write", "test.txt", { text: "edited\n", version: read.version });
  assert.equal(saved.status, 0, saved.error);
  assert.notEqual(saved.data.version, read.version);
  assert.equal(run(a, "write", "test.txt", { text: "stale", version: read.version }).status, 3);
  assert.match(run(a, "diff", "test.txt").data.text, /-first\n\+edited/);
  assert.equal(run(b, "read", "test.txt").data.text, "second\n");
  assert.equal(run(b, "diff", "test.txt").data.text, "");
  assert.equal(run(a, "diff", "test.txt", {}, "folder").data.text, "");
  await rm(join(a, "test.txt"));
  assert.match(run(a, "diff", "test.txt").data.text, /-first/);
});
