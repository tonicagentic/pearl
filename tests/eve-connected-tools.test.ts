import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, test } from "node:test";

import { isConnectionAuthorizationRequiredError } from "eve/connections";
import { pearlLaneState } from "../agent/lib/lane-state.ts";
import { heuristicLaneForMessages } from "../agent/lib/lane-tools.ts";
import { emptyTurnBudget, turnBudgetState } from "../agent/lib/turn-budget.ts";
import { turnClientIntent } from "../agent/lib/turn-context.ts";
import {
  connectionPromptsForParts,
  extractConnectionPromptFromToolOutput,
  getQuickConnectionPrompt,
} from "../lib/chat/connection-prompt.ts";

const fixture = `data:text/javascript,${encodeURIComponent(`
  export const state = { connected: false, edits: [] };
  export const listMailboxSummaries = async () => state.connected
    ? [{ id: "box-1", emailLabel: "user@example.test", status: "connected" }] : [];
  export const listMailRules = async () => [];
  export const getGmailTokenForMailbox = async (_, id) => {
    if (id === "ambiguous") throw new Error("Multiple Gmail accounts are connected. Pass accountId to choose one.");
    if (!state.connected) throw new Error("Connect a Gmail account in Settings.");
    return { token: "fixture", mailbox: { emailLabel: "user@example.test" } };
  };
  export const listGmailLabels = async () => [{ name: "Travel" }];
  export const listGmailDrafts = async () => [{ id: "draft-1" }];
  export const listProfileMemory = async () => ({ entries: [{ index: 11, text: "Oakland" }] });
  export const resolveRecallChat = async () => ({ chatId: "personal", projectId: null });
  export const profileOwner = async ctx => ctx.session.auth.current;
  export const profileCaller = ctx => ctx.session.auth.current?.issuer === "better-auth" ? ctx.session.auth.current : null;
  export const mutateProfileMemory = async (mode, user, op) => {
    state.edits.push([mode, user, op]);
    return { entries: [{ index: 11, text: op.text }] };
  };
`)}`;
const mocked = new Set(["@/lib/mail/accounts", "@/lib/mail/rules", "@/lib/agent/gmail-api", "@/lib/memory/profile-document"]);
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === "@/lib/memory/chat-recall" || name === "./user-profile.ts") return { shortCircuit: true, url: fixture };
    if (mocked.has(name)) return { shortCircuit: true, url: fixture };
    if (name === "./user-connection.js") return next("./user-connection.ts", context);
    if (context.parentURL?.endsWith("/agent/connections/posthog.ts") && name.startsWith("../lib/") && name.endsWith(".js")) {
      return next(name.replace(/\.js$/, ".ts"), context);
    }
    return next(name, context);
  },
});
after(() => hooks.deregister());
const { state } = await import(fixture);
const { readConnectedAccount } = await import("../agent/lib/connected-tools.ts");
const dynamic = Symbol.for("eve.dynamic");
const posthog = (await import("../agent/connections/posthog.ts")).default[dynamic];
const github = (await import("../agent/tools/github_reads.ts")).default[dynamic];
const vercel = (await import("../agent/tools/vercel_reads.ts")).default[dynamic];
const gmail = (await import("../agent/tools/gmail_lists.ts")).default[dynamic];
const listMail = (await import("../agent/tools/list_mail_accounts.ts")).default[dynamic];
const profile = (await import("../agent/tools/profile_edits.ts")).default[dynamic];
const principal = {
  principalType: "user", principalId: "owner", issuer: "better-auth", authenticator: "better-auth",
};
const ctx = {
  session: { id: "session", turn: { id: "turn" }, auth: { current: principal } },
  messages: async () => [{ role: "user", content: "Check my inbox" }],
  memo: async () => true,
};

test("read integrations respect the specialist allowlist and remain deferred", async (t) => {
  t.mock.method(pearlLaneState, "get", () => null);
  for (const group of [github, vercel, gmail, listMail]) {
    assert.equal(await group({ ...ctx, memo: async () => false }), null);
  }
  const tools = { ...await github(ctx), ...await vercel(ctx), ...await gmail(ctx) };
  assert.deepEqual(Object.keys(tools).sort(), [
    "create_github_issue",
    "get_github_file_contents", "get_github_issue", "get_github_pull_request",
    "get_vercel_deployment", "get_vercel_project", "list_gmail_drafts", "list_gmail_labels",
    "list_vercel_deployments", "list_vercel_project_domains", "list_vercel_projects",
    "list_vercel_teams", "search_github_repositories",
  ]);
  for (const [name, tool] of Object.entries(tools)) {
    assert.equal(tool.deferred, true, name);
    assert.equal(typeof tool.execute, "function");
  }
  const schema = tools.get_github_file_contents.inputSchema;
  assert.ok(schema.safeParse({ owner: "a", repo: "b", path: "docs/README.md" }).success);
  assert.ok(!schema.safeParse({ owner: "a", repo: "b", path: "../other" }).success);
});

test("short unrelated chat does not run integration queries; an analysis request can discover email", async (t) => {
  let lane = "voice";
  t.mock.method(pearlLaneState, "get", () => lane);
  const idle = { ...ctx, messages: async () => [{ role: "user", content: "Hi" }], memo: assert.fail };
  assert.equal(await github(idle), null);
  assert.equal(await listMail(idle), null);
  lane = "analysis";
  assert.equal((await listMail(ctx)).deferred, true);
});

test("github and vercel connection mounts require explicit cues outside the tools lane", async (t) => {
  let lane: "voice" | "analysis" | null = "analysis";
  t.mock.method(pearlLaneState, "get", () => lane);

  const neutral = { ...ctx, messages: async () => [{ role: "user", content: "Summarize this plan" }] };
  assert.equal(await github(neutral), null);
  assert.equal(await vercel(neutral), null);

  const githubCue = { ...ctx, messages: async () => [{ role: "user", content: "Check github issue 42" }] };
  const vercelCue = { ...ctx, messages: async () => [{ role: "user", content: "List vercel deployments" }] };
  const githubTools = await github(githubCue);
  const vercelTools = await vercel(vercelCue);
  assert.ok(githubTools && Object.keys(githubTools).length > 0);
  assert.ok(vercelTools && Object.keys(vercelTools).length > 0);
  for (const tool of Object.values(githubTools)) assert.equal(tool.deferred, true);
  for (const tool of Object.values(vercelTools)) assert.equal(tool.deferred, true);

  lane = null;
  assert.ok(await github(neutral));
  assert.ok(await vercel(neutral));
});

test("PostHog mounts for lookups, analysis and follow-ups without bypassing its gates", async (t) => {
  const saved = process.env.POSTHOG_CONNECTOR;
  t.after(() => {
    if (saved === undefined) delete process.env.POSTHOG_CONNECTOR;
    else process.env.POSTHOG_CONNECTOR = saved;
  });
  process.env.POSTHOG_CONNECTOR = "posthog/fixture";
  const user = (content: string) => ({ role: "user", content });
  const lookup = user("what do you see in posthog");
  const analysis = user("Analyze last week's events in PostHog");
  let lane: ReturnType<typeof heuristicLaneForMessages>;
  t.mock.method(pearlLaneState, "get", () => lane);
  const check = (messages: readonly ReturnType<typeof user>[], overrides: Partial<typeof ctx> = {}) => {
    lane = heuristicLaneForMessages(messages);
    return posthog({ ...ctx, messages: async () => messages, ...overrides });
  };

  assert.ok(await check([lookup]));
  assert.ok(await check([analysis]));
  assert.ok(await check([lookup, { role: "assistant", content: "I found a project called Pearl." }, user("And its dashboards?")]));
  assert.equal(await check([user("Analyze this contract")], { memo: assert.fail }), null);
  assert.equal(await check([{ role: "assistant", content: "PostHog" }, user("Hi")], { memo: assert.fail }), null);
  assert.equal(await check([analysis], { memo: async () => false }), null);
  assert.equal(await check([lookup], {
    session: { ...ctx.session, auth: { current: { ...principal, issuer: "other" } } },
    memo: assert.fail,
  }), null);

  t.mock.method(turnBudgetState, "get", () => ({ ...emptyTurnBudget(), modelCalls: 5 }));
  assert.equal(await check([lookup], { memo: assert.fail }), null);
  assert.equal(await check([analysis], { memo: assert.fail }), null);
});

test("the mounted PostHog connection uses the caller's grant and signals when consent is needed", async (t) => {
  const saved = { POSTHOG_CONNECTOR: process.env.POSTHOG_CONNECTOR, VERCEL_OIDC_TOKEN: process.env.VERCEL_OIDC_TOKEN };
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.POSTHOG_CONNECTOR = "posthog/fixture";
  t.mock.method(pearlLaneState, "get", () => "tools");
  const grant = { token: "fixture-posthog-token", expiresAt: Date.now() + 600_000 };
  // The SDK expects a fresh JWT-shaped credential even though all HTTP is mocked.
  const claims = Buffer.from(JSON.stringify({ exp: Math.floor(grant.expiresAt / 1000) })).toString("base64url");
  process.env.VERCEL_OIDC_TOKEN = `e30.${claims}.fixture`;
  const fetch = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).pathname, "/v1/connect/token/posthog%2Ffixture");
    const { subject } = JSON.parse(String(init.body));
    assert.equal(subject.type, "user");
    assert.equal(subject.issuer, "better-auth");
    if (subject.id === "unconnected-user") {
      return Response.json({ error: { code: "user_authorization_required" } }, { status: 401 });
    }
    assert.equal(subject.id, principal.principalId);
    return Response.json(grant);
  });

  const connection = await posthog({
    ...ctx,
    messages: async () => [{ role: "user", content: "List my PostHog projects" }],
  });
  assert.ok(connection);
  const authContext = {
    principal: { type: "user", id: principal.principalId, issuer: principal.issuer },
    connection: { name: "posthog", url: connection.url },
  };
  assert.deepEqual(await connection.auth.getToken(authContext), grant);
  assert.equal(typeof connection.auth.startAuthorization, "function");
  await assert.rejects(connection.auth.getToken({
    ...authContext,
    principal: { ...authContext.principal, id: "unconnected-user" },
  }), isConnectionAuthorizationRequiredError);
  assert.equal(fetch.mock.callCount(), 2);
});

test("chat cards use one local prompt per provider, only from settled tool results", () => {
  const result = { status: "not_connected", provider: "drive", authorizeEndpoint: "/other", resumePrompt: "other" };
  const part = { type: "tool-call", result };
  assert.deepEqual(connectionPromptsForParts([
    { type: "text", result: { ...result, provider: "github" } },
    { ...part, isPreliminary: true, result: { ...result, provider: "calendar" } },
    { ...part, isError: true, result: { ...result, provider: "gmail" } },
    { ...part, result: { ...result, provider: "unknown" } },
    part, part,
    { ...part, result: { connect: { provider: "finances" } } },
    {
      ...part,
      result: {
        status: "ok",
        mailboxes: [
          { accountId: "box-1", status: "not-connected" },
          { accountId: "box-2", status: "unknown" },
        ],
      },
    },
  ]), [
    getQuickConnectionPrompt("drive"),
    getQuickConnectionPrompt("finances"),
    getQuickConnectionPrompt("gmail"),
  ]);
});

test("GitHub and Vercel grants are resolved afresh on resume, not taken from user input", async () => {
  for (const provider of ["github", "vercel"]) {
    let connected = false;
    const read = () => readConnectedAccount(ctx, provider, async (userId) => {
      assert.equal(userId, "owner");
      return connected ? { ok: true, token: "fixture" } : { ok: false };
    }, async (token) => {
      assert.equal(token, "fixture");
      return { found: true };
    });
    const card = extractConnectionPromptFromToolOutput(await read());
    assert.equal(card?.provider, provider);
    assert.equal(card?.authorizeEndpoint, "/api/connections/authorize");
    connected = true;
    assert.deepEqual(await read(), { status: "ok", found: true });
    const guest = { session: { auth: { current: null, initiator: principal } } };
    const result = await readConnectedAccount(guest, provider, assert.fail, assert.fail);
    assert.equal(result.status, "not_connected");
  }
});

test("Gmail shows a Connect card, resumes reads and distinguishes mailbox ambiguity", async (t) => {
  t.mock.method(pearlLaneState, "get", () => null);
  const accounts = await listMail(ctx);
  const { list_gmail_labels: labels, list_gmail_drafts: drafts } = await gmail(ctx);
  for (const tool of [accounts, labels, drafts]) {
    const card = extractConnectionPromptFromToolOutput(await tool.execute({}, ctx));
    assert.equal(card?.authorizeEndpoint, "/api/google-accounts/authorize");
  }
  state.connected = true;
  assert.equal((await accounts.execute({}, ctx)).mailboxes[0].accountId, "box-1");
  assert.equal((await labels.execute({ accountId: "box-1" }, ctx)).labels[0].name, "Travel");
  assert.equal((await drafts.execute({ accountId: "box-1" }, ctx)).drafts[0].id, "draft-1");
  const ambiguous = await labels.execute({ accountId: "ambiguous" }, ctx);
  assert.equal(ambiguous.status, "error");
  assert.equal(extractConnectionPromptFromToolOutput(ambiguous), null);
});

test("profile corrections preserve the index, request approval and cannot cross identity or ephemeral boundaries", async (t) => {
  const prior = { VERCEL: process.env.VERCEL, EVE_MEMORY_BLOB_STORE_ID: process.env.EVE_MEMORY_BLOB_STORE_ID };
  t.after(() => {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.VERCEL = "1";
  process.env.EVE_MEMORY_BLOB_STORE_ID = "fixture";
  let intent = { mode: "agent", ephemeral: false };
  t.mock.method(turnClientIntent, "get", () => intent);
  const { list_memories: list, update_memory: update } = await profile(ctx);
  const executor = { ...ctx, messages: await ctx.messages() };
  assert.equal((await list.execute({}, executor)).entries[0].index, 11);
  assert.equal(await update.approval.request({}), "user-approval");
  const input = { index: 11, text: "Berkeley" };
  assert.deepEqual((await update.execute(input, executor)).entry, input);
  assert.equal(await profile({ session: { auth: { current: { ...principal, issuer: "other" } } } }), null);
  assert.equal(await profile({ ...ctx, conversation: { space: { type: "shared" } } }), null);
  intent = { mode: "plan", ephemeral: false };
  assert.match((await update.execute(input, ctx)).error, /plan mode/i);
  intent = { mode: "agent", ephemeral: true };
  assert.equal(await profile(ctx), null);
  assert.equal((await update.execute(input, ctx)).status, "error");
  assert.deepEqual(state.edits, [["email", "owner", { type: "update", ...input,
    evidence: { chatId: "personal", turnId: "turn" } }]]);
});
