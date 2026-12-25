import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import { codeWorkspaceInput, projectCodePatch } from "../lib/coder/project-code-model.ts";
import { prepareChat, prepareChatInput } from "../lib/db/prepare-chat.ts";
import {
  authorizeCodeManifest, getChatCodeWorkspace, markProjectCodeProvisioned, patchProjectCode, projectCodeEnvelope,
} from "../lib/db/project-code.ts";
import * as schema from "../lib/db/schema.ts";
import { chatPostgres } from "./fixtures/chat-postgres.ts";

test("Project Code accepts clearing project overrides and rejects duplicate roots", () => {
  const id = randomUUID();
  const input = {
    cloudVcpus: null, cloudTimeoutMinutes: null, root: { id, defaultRef: null },
  };
  assert.deepEqual(projectCodePatch.parse(input), input);
  assert.equal(projectCodePatch.safeParse({ cloudVcpus: 99 }).success, false);
  assert.equal(codeWorkspaceInput.safeParse({ roots: [{ id }, { id }] }).success, false);
  assert.equal(prepareChatInput.safeParse({
    requestId: "test", projectId: "project", workMode: "auto", codeWorkspace: { roots: [{ id }] },
  }).success, false);
});

test("Project Code stores an owned manifest once and revokes unlink/relink grants", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async t => {
  const pool = await chatPostgres(t);
  const { generateDrizzleJson, generateMigration } = await import("drizzle-kit/api");
  const empty = generateDrizzleJson({});
  const { user, project, projectGoal, customAgent, connectedAgent, chat, chatEvent, workbenchPin, projectPin, sandboxOpen } = schema;
  const tables = generateDrizzleJson({
    user, project, projectGoal, customAgent, connectedAgent, chat, chatEvent, workbenchPin, projectPin, sandboxOpen,
  }, empty.id);
  await pool.query((await generateMigration(empty, tables)).join("\n"));
  await pool.query(readFileSync("lib/db/migrations/0085_chat_delivery.sql", "utf8"));
  await pool.query(readFileSync("lib/db/migrations/0092_chat_transcript.sql", "utf8"));

  await pool.query(`insert into "user" (id, name, email) values
    ('owner', 'Owner', 'owner@example.test'), ('other', 'Other', 'other@example.test')`);
  await pool.query(`insert into project (id, user_id, name) values ('project', 'owner', 'Workspace')`);
  const configured = await patchProjectCode("owner", "project", {
    addFolder: { alias: "Shared notes" }, cloudVcpus: 4, cloudTimeoutMinutes: 45,
  });
  const root = configured.roots[0];
  assert.equal(root.kind, "folder");
  const cleared = await patchProjectCode("owner", "project", { cloudVcpus: null, cloudTimeoutMinutes: null });
  assert.deepEqual(cleared.settings, { defaultEnvironment: "cloud" });

  const input = prepareChatInput.parse({
    requestId: randomUUID(), projectId: "project", workMode: "coder",
    session: { sessionId: randomUUID(), streamIndex: 0 },
    codeWorkspace: { roots: [{ id: root.id }] },
  });
  await assert.rejects(prepareChat("other", input), /Project not found/);
  const [first, retry] = await Promise.all([prepareChat("owner", input), prepareChat("owner", input)]);
  assert.ok(first);
  assert.deepEqual(retry, first);
  const saved = await getChatCodeWorkspace("owner", first.id);
  assert.equal(saved?.sessionId, input.session?.sessionId);
  assert.equal(saved?.manifest?.roots[0].id, root.id);
  assert.equal(await getChatCodeWorkspace("other", first.id), null);
  assert.equal((await projectCodeEnvelope("owner", "project")).sessions.length, 1);
  await authorizeCodeManifest("owner", saved!.manifest!);
  assert.equal(await markProjectCodeProvisioned("owner", first.id, saved!.manifest!, "old-writer"), false);
  assert.equal(await markProjectCodeProvisioned("owner", first.id, saved!.manifest!, saved!.sessionId!), true);
  assert.equal((await getChatCodeWorkspace("owner", first.id))?.manifest?.provisioned, true);
  await patchProjectCode("owner", "project", { removeFolderId: root.id });
  await assert.rejects(authorizeCodeManifest("owner", saved!.manifest!), /revoked/);

  const pin = randomUUID();
  const generation = randomUUID();
  await pool.query("insert into workbench_pin (id, user_id, owner, name) values ($1, 'owner', 'org', 'website')", [pin]);
  await pool.query("insert into project_pin (id, project_id, pin_id) values ($1, 'project', $2)", [generation, pin]);
  const linked = (await projectCodeEnvelope("owner", "project")).roots[0];
  assert.deepEqual(linked, {
    kind: "repo", id: pin, alias: "website", repo: "org/website", defaultRef: undefined,
    bindingGeneration: generation,
  });
  await pool.query("delete from project_pin where id = $1", [generation]);
  await pool.query("insert into project_pin (id, project_id, pin_id) values ($1, 'project', $2)", [randomUUID(), pin]);
  await assert.rejects(authorizeCodeManifest("owner", {
    projectId: "project", roots: [{
      kind: "repo", id: pin, alias: "website", repo: "org/website", ref: "main", grantId: generation,
    }],
  }), /revoked/);
});
