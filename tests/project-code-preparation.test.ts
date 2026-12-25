import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

import { chatPostgres } from "./fixtures/chat-postgres.ts";
import { prepareChat, prepareChatInput } from "../lib/db/prepare-chat.ts";
import * as schema from "../lib/db/schema.ts";

test("Code preparation requires Code mode and distinct roots with branch names", () => {
  const root = { id: randomUUID(), ref: "feature/ios" };
  const base = { requestId: "test", projectId: "p", workMode: "coder" };
  for (const invalid of [
    { projectId: null, codeWorkspace: { roots: [root] } },
    { workMode: "auto", codeWorkspace: { roots: [root] } },
    { kind: "job", codeWorkspace: { roots: [root] } },
    { codeWorkspace: { roots: [root, root] } },
    { codeWorkspace: { roots: [{ ...root, ref: "refs/heads/main" }] } },
  ]) assert.equal(prepareChatInput.safeParse({ ...base, ...invalid }).success, false);
  assert.ok(prepareChatInput.safeParse({ ...base, codeWorkspace: { roots: [root] } }).success);
});

test("Code preparations bind a project's selected pin and folder exactly once", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async t => {
  const pool = await chatPostgres(t);
  const { generateDrizzleJson, generateMigration } = await import("drizzle-kit/api");
  const empty = generateDrizzleJson({});
  const {
    user, project, projectGoal, customAgent, connectedAgent, chat, chatEvent, devicePushToken,
    pearlAutomation, feedActionCard, projectPin, workbenchPin, sandboxOpen,
  } = schema;
  const initial = generateDrizzleJson({
    user, project, projectGoal, customAgent, connectedAgent, chat, chatEvent, devicePushToken,
    pearlAutomation, feedActionCard, projectPin, workbenchPin, sandboxOpen,
  }, empty.id);
  await pool.query((await generateMigration(empty, initial)).join("\n"));
  await pool.query("alter table project drop column code_config; alter table chat drop column code_manifest");
  for (const migration of ["0085_chat_delivery", "0092_chat_transcript", "0106_project_code"]) {
    await pool.query(readFileSync(`lib/db/migrations/${migration}.sql`, "utf8"));
  }
  const userId = randomUUID();
  const projectId = randomUUID();
  const pinId = randomUUID();
  const grantId = randomUUID();
  await pool.query('insert into "user" (id,name,email) values ($1,$1,$2)', [userId, `${userId}@example.com`]);
  await pool.query("insert into project (id,user_id,name) values ($1,$2,'Code Project')", [projectId, userId]);
  await pool.query("insert into workbench_pin (id,user_id,owner,name) values ($1,$2,'acme','site')", [pinId, userId]);
  await pool.query("insert into project_pin (id,project_id,pin_id) values ($1,$2,$3)", [grantId, projectId, pinId]);
  const github = `data:text/javascript,${encodeURIComponent("export const getGithubUserToken = async () => 'fake-token';")}`;
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === "@/lib/connections/tokens") return { shortCircuit: true, url: github };
      return next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  t.mock.method(globalThis, "fetch", async (input: string) => {
    if (input.endsWith("/git/ref/heads/release/v2")) {
      return Response.json({ ref: "refs/heads/release/v2", object: { type: "commit" } });
    }
    if (input.endsWith("/repos/acme/site")) return Response.json({ full_name: "acme/site", default_branch: "main" });
    return Response.json({}, { status: 404 });
  });
  const { patchProjectCode, projectCodeEnvelope, authorizeCodeManifest } = await import("../lib/db/project-code.ts");
  await assert.rejects(projectCodeEnvelope(randomUUID(), projectId), /not found/);
  const { roots, settings } = await patchProjectCode(userId, projectId, {
    defaultEnvironment: "local", cloudVcpus: 2, cloudTimeoutMinutes: 30,
    root: { id: pinId, alias: "Web", defaultRef: "release/v2" }, addFolder: { alias: "Notes" },
  });
  const folder = roots.find(root => root.kind === "folder")!;
  assert.deepEqual(settings, { defaultEnvironment: "local", cloudVcpus: 2, cloudTimeoutMinutes: 30 });
  const pinned = { id: pinId, alias: "Web", kind: "repo", repo: "acme/site", defaultRef: "release/v2" };
  assert.deepEqual(roots[0], { ...pinned, bindingGeneration: grantId });
  const input = prepareChatInput.parse({
    requestId: randomUUID(), projectId, workMode: "coder", message: "Use both roots",
    codeWorkspace: { roots: [{ id: pinId }, { id: folder.id }] },
  });
  const [first, retry] = await Promise.all([prepareChat(userId, input), prepareChat(userId, input)]);
  assert.ok(first);
  assert.deepEqual(retry, first);
  const { sessions } = await projectCodeEnvelope(userId, projectId);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].id, first.id);
  assert.deepEqual(sessions[0].roots, [{ ...pinned, ref: "release/v2" }, folder]);
  const { rows } = await pool.query("select code_manifest from chat where id=$1", [first.id]);
  assert.equal(rows[0].code_manifest.roots[0].grantId, grantId);
  await assert.rejects(prepareChat(userId, {
    ...input, requestId: randomUUID(), chatId: first.id, codeWorkspace: { roots: [{ id: folder.id }] },
  }), /cannot change/);
  await assert.rejects(prepareChat(userId, {
    ...input, requestId: randomUUID(), codeWorkspace: { roots: [{ id: pinId, ref: "not-a-branch" }] },
  }), /Branch .* is not available/);
  await patchProjectCode(userId, projectId, { removeFolderId: folder.id });
  await assert.rejects(authorizeCodeManifest(userId, rows[0].code_manifest), /revoked/);
  assert.deepEqual(await prepareChat(userId, input), first); // a lost-response retry cannot rebind the revoked root
});
