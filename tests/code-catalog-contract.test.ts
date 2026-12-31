import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { chatPostgres } from "./fixtures/chat-postgres.ts";
import { prepareChat, prepareChatInput } from "../lib/db/prepare-chat.ts";
import * as schema from "../lib/db/schema.ts";

test("desktop catalog snapshots setup and access without opening a VM", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async t => {
  const pool = await chatPostgres(t);
  const { generateDrizzleJson, generateMigration } = await import("drizzle-kit/api");
  const empty = generateDrizzleJson({});
  const { user, project, projectGoal, customAgent, connectedAgent, chat, chatEvent, devicePushToken,
    pearlAutomation, feedActionCard, projectPin, workbenchPin, sandboxOpen } = schema;
  const tables = generateDrizzleJson({ user, project, projectGoal, customAgent, connectedAgent,
    chat, chatEvent, devicePushToken, pearlAutomation, feedActionCard, projectPin, workbenchPin, sandboxOpen }, empty.id);
  await pool.query((await generateMigration(empty, tables)).join("\n"));
  for (const name of ["0085_chat_delivery", "0092_chat_transcript", "0114_code_profiles"]) {
    await pool.query(readFileSync(`lib/db/migrations/${name}.sql`, "utf8"));
  }
  const owner = randomUUID(), other = randomUUID();
  for (const id of [owner, other]) {
    await pool.query('insert into "user" (id,name,email) values ($1,$1,$2)', [id, `${id}@example.com`]);
  }
  const mocks: Record<string, string> = {
    "@/lib/setup": `export const getSetupStatus = async () => ({ appReady: true, storageMode: "database" });`,
    "@/lib/session": `export const getServerViewer = async (_, headers) =>
      headers.has("test-user") ? { id: headers.get("test-user") } : null;`,
    "@/lib/billing/cloud-sandbox": `
      export class CloudSandboxPlanError extends Error { status = 402 }
      export function assertCloudSandboxAccess() { throw new CloudSandboxPlanError(); }
    `,
    "@/lib/coder/project-code-github": `
      export async function resolveGitHubBranch(user, repo, ref) { return ref ?? "main"; }
      export async function assertGitHubRootAccess() {}
    `,
    "@/lib/sandbox/store": `export async function getSandboxSettings() { return { coderVcpus: 2, coderTimeoutMinutes: 30 }; }`,
    "@/lib/billing/sandbox-meter": `export async function noteSandboxStopped() {}`,
    "@vercel/sandbox": `
      export const Sandbox = {
        async get({ resume }) {
          if (resume !== false) throw Error("Unexpected compute");
          throw Object.assign(new Error("No running VM"), { response: { status: 404 } });
        },
        async getOrCreate() { throw Error("Unexpected compute"); }
      };
    `,
  };
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (Object.hasOwn(mocks, name)) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(mocks[name]!)}` };
      return next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const { GET, POST, DELETE } = await import("../app/api/code/route.ts");
  const requestFor = (userId: string, profile?: object, id?: string) => new Request(
    `https://example.test/api/code${id ? `?id=${id}` : ""}`, {
      method: profile ? "POST" : id ? "DELETE" : "GET",
      headers: userId ? { "test-user": userId } : {},
      body: profile ? JSON.stringify(profile) : undefined,
    });
  const codeCatalog = async (userId: string) => {
    const response = await GET(requestFor(userId));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    return response.json();
  };
  assert.equal((await GET(requestFor(""))).status, 401);
  assert.equal((await POST(requestFor(owner, { name: "App", repo: "example/app", path: "/tmp/local" }))).status, 400);
  const { authorizeCodeManifest, getChatCodeWorkspace } = await import("../lib/db/project-code.ts");
  const saved = await POST(requestFor(owner, { name: "App", repo: "example/app", setup: "npm ci" }));
  assert.equal(saved.status, 200);
  const profile = await saved.json();
  const request = prepareChatInput.parse({
    requestId: randomUUID(), kind: "chat", workMode: "coder", sandbox: { version: 1, kind: "code", profileId: profile.id },
  });
  await assert.rejects(prepareChat(other, request), /not found/);
  const first = await prepareChat(owner, request);
  assert.ok(first);
  const initial = await codeCatalog(owner);
  assert.equal(initial.version, 1);
  assert.equal(initial.capabilities.git, 1);
  assert.equal(initial.capabilities.runs, 1);
  assert.equal(initial.sessions.length, 1);
  assert.equal(initial.sessions[0].projectId, null);
  assert.deepEqual(initial.sessions[0].setup, ["npm ci"]);
  assert.ok(!JSON.stringify(initial).includes("grantId"));
  assert.equal((await codeCatalog(other)).sessions.length, 0);
  const code = await getChatCodeWorkspace(owner, initial.sessions[0].id);
  assert.ok(code?.manifest);
  assert.ok(!code.manifest.provisioned);
  const review = await import("../app/api/chats/[id]/code/route.ts");
  const context = { params: Promise.resolve({ id: initial.sessions[0].id }) };
  const read = (id: string) => review.GET(new Request(`https://example.test/api/chats/${initial.sessions[0].id}/code?rootId=${profile.id}`,
    { headers: { "test-user": id } }), context);
  assert.equal((await read(other)).status, 404);
  assert.equal((await read(owner)).status, 402);
  assert.ok(!(await getChatCodeWorkspace(owner, initial.sessions[0].id))?.manifest?.provisioned);
  assert.equal((await POST(requestFor(owner, { ...profile, setup: "npm test", ref: "release" }))).status, 200);
  assert.deepEqual(await prepareChat(owner, request), first);
  assert.deepEqual((await codeCatalog(owner)).sessions, initial.sessions);
  await authorizeCodeManifest(owner, code.manifest);
  assert.equal((await DELETE(requestFor(other, undefined, profile.id))).status, 404);
  assert.equal((await DELETE(requestFor(owner, undefined, profile.id))).status, 200);
  await assert.rejects(authorizeCodeManifest(owner, code.manifest), /revoked/);
  const bash = prepareChatInput.parse({ requestId: randomUUID(), sandbox: { version: 1, kind: "bash" } });
  assert.ok(await prepareChat(owner, bash));
  assert.equal((await codeCatalog(owner)).sessions.length, 1);
});
