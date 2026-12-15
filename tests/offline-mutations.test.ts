import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { Pool } from "pg";

import { getDb } from "../lib/db/client.ts";
import { issueHistoryOptions } from "../lib/db/issues.ts";
import * as schema from "../lib/db/schema.ts";
import { createKey, deleteResponse, expectedVersion } from "../lib/offline-http.ts";

const key = "temp:27d95c6a-b5c3-4e00-abc2-128ca97fed24";
const request = (headers: Record<string, string> = {}, body?: object, method = "POST") =>
  new Request("http://test.local/", { method, headers, body: JSON.stringify(body) });
const version = (updatedAt: string) => ({ "If-Unmodified-Since-Ms": String(Date.parse(updatedAt)) });

test("optional headers accept temporary IDs and epoch milliseconds, rejecting malformed writes", async () => {
  assert.equal(createKey(request()), undefined);
  assert.equal(expectedVersion(request()), undefined);
  assert.equal(createKey(request({ "idempotency-key": key })), key);
  assert.equal(expectedVersion(request({ "if-unmodified-since-ms": "0" })), 0);
  assert.throws(() => createKey(request({ "Idempotency-Key": " " })));
  assert.throws(() => createKey(request({ "Idempotency-Key": "x".repeat(256) })));
  for (const value of ["", "-1", "1.1", "42e3", "123foo", "99999999999999999"]) {
    const response = await deleteResponse(request({ "If-Unmodified-Since-Ms": value }), "Note",
      async () => assert.fail("Invalid versions must not delete"));
    assert.equal(response.status, 400);
  }
});

test("history options reject invalid limits and cursors", () => {
  assert.equal(issueHistoryOptions(new URLSearchParams())?.limit, 200);
  for (const query of ["limit=0", "limit=501", "limit=5.1", "cursor=", "cursor=bogus"]) {
    assert.equal(issueHistoryOptions(new URLSearchParams(query)), null);
  }
});

// PEARL_TEST_POSTGRES=1 node --import ./scripts/register-at-alias.mjs --test tests/offline-mutations.test.ts
// Private Unix socket only; exercise real concurrent sessions and the migration.
test("offline routes on private PostgreSQL", { skip: process.env.PEARL_TEST_POSTGRES !== "1" }, async t => {
  const socket = mkdtempSync("/tmp/pearl-offline-");
  const data = `${socket}/data`;
  const previous = process.env.DATABASE_URL;
  let pool: Pool | undefined;
  let started = false;
  t.after(async () => {
    await pool?.end();
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
    if (started) execFileSync("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    rmSync(socket, { recursive: true, force: true });
  });
  execFileSync("initdb", ["-D", data, "-U", "tester", "-A", "trust", "--no-sync", "--locale=C", "-E", "UTF8"]);
  execFileSync("pg_ctl", ["-D", data, "-l", `${socket}/log`, "-o", `-k ${socket} -h ''`, "-w", "start"]);
  started = true;
  process.env.DATABASE_URL = `postgresql://tester@localhost:5432/postgres?host=${encodeURIComponent(socket)}`;
  pool = (getDb() as unknown as { $client: Pool }).$client;
  assert.equal((await pool.query("SHOW unix_socket_directories")).rows[0].unix_socket_directories, socket);
  const { generateDrizzleJson, generateMigration } = await import("drizzle-kit/api");
  const empty = generateDrizzleJson({});
  const { user, area, issue, project, projectGoal, projectNote, taskList, taskListItem, wikiUserKey,
    projectLabel, projectLabelAssignment } = schema;
  const base = generateDrizzleJson({ user, area, issue, project, projectGoal, projectNote, taskList,
    taskListItem, wikiUserKey, projectLabel, projectLabelAssignment,
    userSkill: schema.userSkill, customAgent: schema.customAgent, connectedAgent: schema.connectedAgent,
    chat: schema.chat, projectUpdate: schema.projectUpdate }, empty.id);
  await pool.query((await generateMigration(empty, base)).join("\n"));
  await pool.query("DROP INDEX idx_issue_user_history; ALTER TABLE issue DROP COLUMN updated_at;");
  await pool.query(readFileSync("lib/db/migrations/0083_offline_mutations.sql", "utf8"));
  await pool.query(`INSERT INTO "user"(id,name,email) VALUES ('a','a','a@test'), ('b','b','b@test')`);

  const stubs: Record<string, string> = {
    "@/lib/setup": `export const getSetupStatus = () => ({ storageMode: "database" })`,
    "@/lib/session": `export function getServerViewer(_, headers) {
      const id = headers.get("viewer") ?? "a"; return { id, name: id, email: id + "@test" }
    }`,
    "@/lib/project-files": "export const backfillPlansToProjectFiles = async () => 0",
  };
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (Object.hasOwn(stubs, name)) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[name])}` };
      return next(name === "next/server" ? "next/server.js" : name, context);
    },
  });
  t.after(() => hooks.deregister());
  const keyed = { "Idempotency-Key": key };
  for (const [resource, table, body, patch] of [
    ["project", "project", { name: "Trip" }, { name: "Journey" }],
    ["goal", "project_goal", { title: "Learn" }, { status: "done" }],
    ["note", "project_note", { title: "Ideas", markdown: "body" }, { markdown: "changed" }],
    ["issue", "issue", { op: "create", areaName: "New", title: "Call" }, { title: "Called" }],
  ] as const) {
    await t.test(`${resource}: concurrent replay, scoped version checks and deletion`, async () => {
      const list = await import(`../app/api/${resource}s/route.ts`);
      const detail = resource === "issue" ? list : await import(`../app/api/${resource}s/[id]/route.ts`);
      const create = async (viewer: string) => list.POST(request({ ...keyed, viewer }, body));
      const results = await Promise.all([create("a"), create("a"), create("b")]);
      const [a, retry, b] = await Promise.all(results.map(async response => {
        const payload = await response.json();
        assert.equal(response.status, 200, payload.error);
        return payload[resource];
      }));
      assert.equal(a.id, retry.id);
      assert.notEqual(a.id, b.id);
      assert.equal((await pool!.query(`SELECT id FROM ${table}`)).rowCount, 2);
      const context = { params: Promise.resolve({ id: a.id }) };
      const edit = () => resource === "issue"
        ? list.POST(request(version(a.updatedAt), { op: "update", id: a.id, ...patch }))
        : detail.PATCH(request(version(a.updatedAt), patch, "PATCH"), context);
      const remove = (updatedAt: string, viewer = "a") => resource === "issue"
        ? list.POST(request({ viewer, ...version(updatedAt) }, { op: "delete", id: a.id }))
        : detail.DELETE(request({ viewer, ...version(updatedAt) }, undefined, "DELETE"), context);
      const edits = await Promise.all([edit(), edit()]);
      assert.deepEqual(edits.map(r => r.status).sort(), [200, 409]);
      assert.equal((await edits.find(r => !r.ok).json()).code, "conflict");
      let updated = (await edits.find(r => r.ok).json())[resource];
      assert.ok(Date.parse(updated.updatedAt) > Date.parse(a.updatedAt));
      const replayed = (await (await create("a")).json())[resource];
      assert.equal(replayed.id, a.id);
      assert.equal(replayed.updatedAt, updated.updatedAt);
      assert.equal((await remove(a.updatedAt)).status, 409);
      assert.equal((await remove(a.updatedAt, "b")).status, 404);
      if (resource === "issue") {
        for (const op of ["resolve", "reopen"]) {
          const change = (stamp: string) => list.POST(request(version(stamp), { op, id: a.id }));
          assert.equal((await change(a.updatedAt)).status, 409);
          updated = (await (await change(updated.updatedAt)).json()).issue;
          assert.equal(updated.status, op === "resolve" ? "resolved" : "open");
        }
      }
      assert.equal((await remove(updated.updatedAt)).status, 200);
      assert.equal((await create("a")).status, 409);
      assert.equal((await pool!.query(`SELECT id FROM ${table}`)).rowCount, 1);
    });
  }

  await t.test("a denied send clears only its owner's matching pending marker", async () => {
    const { markChatPendingMessage, clearChatPendingMessage } = await import("../lib/db/queries.ts");
    const chatId = "pending-chat";
    await pool!.query("INSERT INTO chat(id,user_id) VALUES ($1,'a')", [chatId]);
    const pending = async () => (await pool!.query(
      "SELECT pending_user_message, pending_user_message_created_at FROM chat WHERE id=$1", [chatId],
    )).rows[0];
    await markChatPendingMessage({ chatId, userId: "a", message: "denied" });
    await markChatPendingMessage({ chatId, userId: "a", message: "new draft" });
    await clearChatPendingMessage({ chatId, userId: "a", expectedMessage: "denied" });
    await clearChatPendingMessage({ chatId, userId: "b", expectedMessage: "new draft" });
    assert.equal((await pending()).pending_user_message, "new draft");
    await clearChatPendingMessage({ chatId, userId: "a", expectedMessage: " new draft " });
    assert.deepEqual(await pending(), { pending_user_message: null, pending_user_message_created_at: null });
  });

  await t.test("retried agent and skill creates recover their original IDs, including the agent chat", async () => {
    const projects = await import("../app/api/projects/route.ts");
    const { project } = await (await projects.POST(request({}, { name: "Agents" }))).json();
    const agents = await import("../app/api/custom-agents/route.ts");
    const skills = await import("../app/api/skills/route.ts");
    const agent = () => agents.POST(request({}, { mutationId: key, name: "Planner", projectId: project.id }));
    const skill = () => skills.POST(request({}, {
      op: "create", mutationId: key, slug: "writing", title: "Writing", enabled: false,
      description: "Draft a letter.", markdown: "Ask for the recipient.",
    }));
    const reliable = async (post: () => Promise<Response>, field: string) => {
      const saved = await Promise.all([post(), post()].map(async result => {
        const response = await result;
        const body = await response.json();
        assert.equal(response.status, 200, body.error);
        return body[field];
      }));
      assert.ok(saved[0].id);
      assert.equal(saved[0].id, saved[1].id);
      return saved;
    };
    const [first, second] = await reliable(agent, "agent");
    assert.ok(first.chatId);
    assert.equal(first.chatId, second.chatId);
    const [created] = await reliable(skill, "skill");
    assert.notEqual(created.id, first.id);
    assert.equal((await pool!.query("select id from chat where custom_agent_id=$1", [first.id])).rowCount, 1);
  });

  await t.test("activity receipts advance only the original parent versions, even after a lost response", async () => {
    const projects = await import("../app/api/projects/route.ts");
    const goals = await import("../app/api/goals/route.ts");
    const projectPosts = await import("../app/api/projects/[id]/updates/route.ts");
    const goalPosts = await import("../app/api/goals/[id]/updates/route.ts");
    const projectDetail = await import("../app/api/projects/[id]/route.ts");
    const goalDetail = await import("../app/api/goals/[id]/route.ts");
    const { project } = await (await projects.POST(request({}, { name: "Activity" }))).json();
    const { goal } = await (await goals.POST(request({}, { title: "Ship", projectId: project.id }))).json();
    const p = { params: Promise.resolve({ id: project.id }) };
    const g = { params: Promise.resolve({ id: goal.id }) };
    const post = (viewer = "a") => goalPosts.POST(request({ viewer }, {
      body: "Testing", mutationId: "one", progressStatus: "ahead",
    }), g);
    assert.equal((await post("b")).status, 404);
    const [first, duplicate] = await Promise.all([post(), post()].map(async pending => (await pending).json()));
    assert.ok(first.update, first.error);
    assert.deepEqual(first.update, duplicate.update);
    const transition = (family: string, parent: { id: string; updatedAt: string }) => {
      const stamp = first.update.parentVersions.find((v: { entity: string }) => v.entity === `${family}:${parent.id}`);
      assert.equal(stamp.before, Date.parse(parent.updatedAt));
      assert.ok(stamp.after > stamp.before);
      return { "If-Unmodified-Since-Ms": String(stamp.after) };
    };
    const goalHeader = transition("goal", goal);
    const projectHeader = transition("project", project);
    const edit = await goalDetail.PATCH(request(goalHeader, { title: "Shipped" }, "PATCH"), g);
    assert.equal(edit.status, 200);
    assert.equal((await edit.json()).goal.progressStatus, "ahead");
    const result = await projectDetail.PATCH(request(projectHeader, { name: "Published" }, "PATCH"), p);
    assert.equal(result.status, 200);
    const updated = (await result.json()).project;
    const retry = await (await post()).json();
    assert.deepEqual(retry.update.parentVersions, first.update.parentVersions);
    assert.equal((await projectDetail.PATCH(request(projectHeader, { name: "Stale" }, "PATCH"), p)).status, 409);
    const direct = await projectPosts.POST(request({}, { body: "Done", mutationId: "two" }), p);
    const { update } = await direct.json();
    assert.equal(update.parentVersions.length, 1);
    assert.equal(update.parentVersions[0].before, Date.parse(updated.updatedAt));
    assert.equal(update.parentVersions[0].entity, `project:${project.id}`);
  });

  await t.test("nested creates share the same receipt; removing the project invalidates child versions", async () => {
    const projects = await import("../app/api/projects/route.ts");
    const { project } = await (await projects.POST(request({}, { name: "Parent" }))).json();
    const context = { params: Promise.resolve({ id: project.id }) };
    for (const resource of ["note", "goal"]) {
      const list = await import(`../app/api/projects/[id]/${resource}s/route.ts`);
      const nested = await import(`../app/api/projects/[id]/${resource}s/[${resource}Id]/route.ts`);
      const root = await import(`../app/api/${resource}s/route.ts`);
      const childKey = { "Idempotency-Key": "nested" };
      const child = (await (await list.POST(request(childKey, { title: "Child" }), context)).json())[resource];
      const replay = await root.POST(request(childKey, { title: "Child", projectId: project.id }));
      assert.equal((await replay.json())[resource].id, child.id);
      const params = Promise.resolve({ id: project.id, [`${resource}Id`]: child.id });
      const edit = await nested.PATCH(request({}, { title: "New" }, "PATCH"), { params });
      assert.equal(edit.status, 200);
      const stale = request(version(child.updatedAt), undefined, "DELETE");
      assert.equal((await nested.DELETE(stale, { params })).status, 409);
    }
    const { DELETE } = await import("../app/api/projects/[id]/route.ts");
    const before = await pool!.query(`SELECT id, updated_at FROM project_note WHERE project_id=$1`, [project.id]);
    assert.equal((await DELETE(request({}, undefined, "DELETE"), context)).status, 200);
    const notes = await import("../app/api/notes/[id]/route.ts");
    const note = before.rows[0];
    const stale = request(version(note.updated_at.toISOString()), undefined, "DELETE");
    assert.equal((await notes.DELETE(stale, { params: Promise.resolve({ id: note.id }) })).status, 409);
  });

  await t.test("history pages include old bodies and exact timestamp ties without changing the inbox", async () => {
    const { GET } = await import("../app/api/issues/route.ts");
    await pool!.query(`INSERT INTO issue(id,user_id,title,description,area_id,status,created_at,resolved_at)
      SELECT 'old-' || i, 'a', 'Old', 'details', area.id, 'resolved',
        timestamp '2025-01-01 00:00:00.000123' + (i % 2) * interval '1 microsecond',
        now() - interval '14 days' FROM area, generate_series(1,25) i WHERE area.user_id='a'`);
    const inbox = await (await GET(request({}, undefined, "GET"))).json();
    assert.deepEqual(inbox.issues, []);
    assert.ok(!("nextCursor" in inbox));
    const seen = new Set<string>();
    let cursor: string | null = null;
    do {
      const query = `all=1&limit=6${cursor ? `&cursor=${cursor}` : ""}`;
      const page = await (await GET(new Request(`http://test.local/?${query}`))).json();
      assert.equal(page.issues.length, Math.min(6, 25 - seen.size));
      for (const row of page.issues) {
        assert.equal(row.description, "details");
        assert.ok(!seen.has(row.id));
        seen.add(row.id);
      }
      cursor = page.nextCursor;
    } while (cursor);
    assert.equal(seen.size, 25);
    assert.equal(cursor, null);
  });
});
