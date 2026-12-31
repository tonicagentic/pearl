import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Sandbox } from "@vercel/sandbox";
import { codeQuery, codeAction, reviewProgram } from "../lib/coder/code-review.ts";
import { codeProfileInput } from "../lib/coder/project-code-model.ts";
import { prepareChatInput } from "../lib/db/prepare-chat.ts";
import { codeRuns, startCodeRun } from "../lib/db/code-runs.ts";
import { chatPostgres } from "./fixtures/chat-postgres.ts";

test("Code API rejects incompatible selections, unreviewable paths and remote writes", () => {
  const rootId = randomUUID();
  const target = { rootId, version: "a".repeat(64) };
  for (const body of [
    { action: "stage", path: "../foo" }, { action: "stage", path: ".env" },
    { action: "push" }, { action: "cancel", runId: "sdk-id" }, { action: "run", command: " " },
    { action: "commit", message: "ok", version: "" },
  ]) assert.equal(codeAction.safeParse({ ...target, ...body }).success, false);
  assert.ok(codeAction.safeParse({ ...target, action: "stage", path: "-weird" }).success);
  assert.equal(codeQuery.safeParse({ rootId, action: "diff" }).success, false);
  assert.equal(codeQuery.safeParse({ rootId, limit: 9999 }).success, false);
  const profile = { name: "Main", repo: "ACME/Repo", vcpus: 2, timeoutMinutes: 30 };
  assert.equal(codeProfileInput.parse(profile).repo, "acme/repo");
  for (const change of [{ repo: "../a" }, { ref: "--option" }, { vcpus: 3 }, { timeoutMinutes: 0 }]) {
    assert.equal(codeProfileInput.safeParse({ ...profile, ...change }).success, false);
  }
  for (const sandbox of [
    { kind: "bash", version: 1, profileId: rootId }, { kind: "code", version: 2 },
    { kind: "code", version: 1, profileId: rootId },
  ]) {
    assert.equal(prepareChatInput.safeParse({ requestId: "r", projectId: "project", sandbox }).success, false);
  }
});

test("review binds staged objects, dirty bytes, branch and HEAD, and stages literal paths only", async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "pearl-review-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", [
    "-c", "core.hooksPath=/dev/null", "-c", "user.name=Test", "-c", "user.email=test@example.org", ...args,
  ], { cwd: dir, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "fixture");
  await writeFile(join(dir, "one"), "base\n");
  git("add", "one");
  git("commit", "--no-gpg-sign", "-qm", "base");
  const call = (action: string, patch: object = {}, expected = 0) => {
    const result = spawnSync("python3", ["-I", "-c", reviewProgram, dir, "repo"], {
      encoding: "utf8", input: JSON.stringify({ action, cursor: 0, limit: 25, ...patch }),
    });
    assert.equal(result.status, expected, result.stderr);
    return result.stdout && JSON.parse(result.stdout);
  };
  await writeFile(join(dir, "one"), "edited\n");
  await writeFile(join(dir, "-*"), "literal\n");
  const state = call("changes", { limit: 1 });
  assert.equal(state.branch, "fixture");
  assert.equal(state.nextCursor, 1);
  assert.equal(call("changes", { cursor: 1 }).changes.length, 1);
  const page = call("diff", { path: "one", limit: 1 });
  assert.equal(page.nextCursor, 1);
  assert.match(call("diff", { path: "one", cursor: 1 }).text, /-base\n\+edited/);
  assert.match(call("diff", { path: "-*" }).text, /\+literal/);
  await writeFile(join(dir, "one"), "another\n");
  call("stage", { path: "one", version: state.version }, 3);
  const staged = call("stage", { path: "-*", version: call("changes").version });
  assert.equal(git("diff", "--cached", "--name-only"), "-*");
  assert.match(call("diff", { path: "-*", staged: "true" }).text, /\+literal/);
  const reset = call("unstage", { path: "-*", version: staged.version });
  assert.equal(git("diff", "--cached", "--name-only"), "");
  const ready = call("stage", { path: "one", version: reset.version });
  git("switch", "-qc", "new");
  call("commit", { message: "stale", version: ready.version }, 3);
  const done = call("commit", { message: "reviewed", version: call("changes").version });
  assert.notEqual(done.head, ready.head);
  assert.equal(git("log", "-1", "--format=%s"), "reviewed");
  assert.equal(git("show", "HEAD:one"), "another");
  assert.deepEqual(done.changes.map((c: { path: string }) => c.path), ["-*"]);
});

test("runs are scoped to the VM session, cancellable, bounded and never replayed", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async t => {
  const pool = await chatPostgres(t);
  await pool.query(`create table "user"(id text primary key); create table chat(id text primary key);
    insert into chat values ('a'), ('b')`);
  await pool.query(await readFile("lib/db/migrations/0114_code_profiles.sql", "utf8"));
  let launches = 0, kills = 0;
  const handle = {
    cmdId: "sdk-id", exitCode: null as number | null,
    async *logs() { yield { data: "GITHUB_TOKEN=secret\n" + "x".repeat(40_000) }; },
    async kill() { kills++; },
  };
  const session = {
    sessionId: "vm1", async runCommand() { launches++; return handle; },
    async getCommand(id: string) { assert.equal(id, handle.cmdId); return handle; },
  };
  const checkout = {
    sandbox: { currentSession: () => session } as unknown as Sandbox, root: { id: randomUUID() }, dir: "/fixture",
  };
  await assert.rejects(startCodeRun("a", checkout, "git push origin main"), /approved/);
  const id = await startCodeRun("a", checkout, "pnpm test");
  await assert.rejects(startCodeRun("a", checkout, "retry"), /already active/);
  await assert.rejects(codeRuns("b", checkout, id, true), /not found/);
  const [running] = await codeRuns("a", checkout);
  assert.equal(running.status, "running");
  assert.doesNotMatch(running.output, /secret/);
  assert.match(running.output, /truncated/);
  assert.equal((await codeRuns("a", checkout, id, true))[0].status, "cancelled");
  assert.equal(kills, 1);
  const next = await startCodeRun("a", checkout, "test");
  session.sessionId = "vm2";
  assert.equal((await codeRuns("a", checkout, next, true))[0].status, "interrupted");
  assert.equal(kills, 1);
  const final = await startCodeRun("a", checkout, "test");
  handle.exitCode = 7;
  assert.equal((await codeRuns("a", checkout, final))[0].exitCode, 7);
  assert.equal(launches, 3);
});
