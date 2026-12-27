import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, beforeEach, test } from "node:test";

import { workProfile } from "../agent/lib/work-mode.ts";
import { turnClientIntent } from "../agent/lib/turn-context.ts";
import {
  CONNECTION_READONLY_ALLOWLISTS, CONNECTION_VERCEL_ALLOWLIST, CONNECTION_WRITE_TOOLS,
} from "../agent/lib/connection-allowlists.ts";

const fixture = `data:text/javascript,${encodeURIComponent(`
  export const state = {};
  export const CODE_REPO_DIR = "/vercel/sandbox/repo";
  export const getCodeCheckout = async (ctx, repo) => {
    state.opened.push([ctx.session.id, repo]);
    return { sandbox: state.sandbox, dir: CODE_REPO_DIR };
  };
  export const codeScopeForTool = async () => ({ scope: state.codeScope });
  export const listBuiltinSpecialistIntegrationAllowlist = async () => state.allowed;
  export const getVercelUserToken = async user => {
    state.tokens.push(user);
    return "fixture-vercel-token";
  };
  export const getGithubUserToken = async user => {
    state.tokens.push(user);
    return "fixture-github-token";
  };
  export const checkShipAccess = async input => ({ status: "ok", github: input });
  export const listExpoAccountsAndProjects = async ({userId}) => ({
    connected: true, username: userId, projects: [], accounts: [],
  });
  export const upsertChatPreviewForSession = async (...args) => state.pins.push(args);
`)}`;
const mocks = new Set([
  "@/lib/builtin-specialists/prefs", "@/lib/connections/tokens", "@/lib/db/chat-previews",
  "@/lib/connections/expo-projects", "@/lib/coder/ship-access", "@/lib/coder/workspace",
]);
const hooks = registerHooks({
  resolve(name, ctx, next) {
    if (mocks.has(name) || (name === "./workspace.ts" && ctx.parentURL?.endsWith("/workspace-shipping.ts"))) {
      return { url: fixture, shortCircuit: true };
    }
    return next(name, ctx);
  },
});
after(() => hooks.deregister());

const { state, CODE_REPO_DIR } = await import(fixture);
const dynamic = Symbol.for("eve.dynamic");
const shipping = (await import("../agent/tools/code_shipping.ts")).default[dynamic];
const connectors = (await import("../agent/connections/code.ts")).default[dynamic];
const vercel = (await import("../agent/connections/vercel.ts")).default[dynamic];
const childEnv = (await import("../agent/lib/coder/tools/run_with_env.ts")).default;
const childPreview = (await import("../agent/lib/coder/tools/publish_dev_server.ts")).default;
const principal = { principalId: "user", principalType: "user", issuer: "better-auth" };
const ctx = {
  turn: { id: "turn" },
  session: { id: "chat", auth: { current: principal } },
  abortSignal: new AbortController().signal,
  getSandbox: assert.fail,
};
const repo = { owner: "org", repo: "site" };
const commandOutput = (stdout = "", stderr = "", exitCode = 0) => ({
  stdout: async () => stdout, stderr: async () => stderr, exitCode,
});

beforeEach((t) => {
  const env = {
    PEARL_INLINE_MODES: "coder", EXPO_CONNECTOR: "expo/fixture", NEON_CONNECTOR: "neon/fixture",
    BETTERSTACK_CONNECTOR: "betterstack/fixture", VERCEL_CONNECTOR: "vercel/fixture",
  };
  for (const [key, value] of Object.entries(env)) {
    const prior = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (prior === undefined) delete process.env[key];
      else process.env[key] = prior;
    });
  }
  const sandbox = {
    name: "workspace",
    currentSession: () => sandbox,
    update: async ({ networkPolicy }) => { state.policies.push(networkPolicy); },
    readFileToBuffer: async ({ path }) => {
      state.paths.push(path);
      return Buffer.from(JSON.stringify(path.endsWith("/package.json")
        ? { scripts: { dev: "vite --port 5173" } }
        : { projectId: "prj_1", orgId: "team_1" }));
    },
    domain: port => `https://test-${port}.vercel.run`,
    runCommand: async options => {
      state.commands.push(options);
      if (options.cmd === "realpath") return commandOutput(options.args.at(-1));
      if (options.cmd === "node") return commandOutput("https://test.vercel.app\n");
      if (options.env?.MY_KEY) return commandOutput("hello private-value", "private-value");
      return commandOutput();
    },
  };
  Object.assign(state, {
    sandbox, allowed: null, codeScope: null, commands: [], paths: [], policies: [], opened: [], pins: [], tokens: [],
    profile: {
      turnId: "turn", userId: "user", mode: "coder", inline: true, plan: false,
      external: false, integrations: null,
    },
  });
  t.mock.method(workProfile, "get", () => state.profile);
  t.mock.method(turnClientIntent, "get", () => ({ mode: "agent" }));
  t.mock.method(globalThis, "fetch", async (...args) => state.fetch(...args));
  state.fetch = assert.fail;
});

test("root shipping is private, signed-in, mode-independent and rechecks permissions on execution", async () => {
  const tools = await shipping(ctx);
  assert.deepEqual(Object.keys(tools).sort(), [
    "deploy_vercel", "deployment_logs", "ensure_ship_access", "list_expo_projects", "merge_pr",
    "pin_expo_preview", "preview_check", "publish_dev_server", "report_handoff", "run_with_env",
  ]);
  for (const tool of Object.values(tools)) assert.equal(tool.availableInSubagents, false);
  for (const denied of [
    { ...ctx, turn: { id: "next" } },
    { ...ctx, session: { ...ctx.session, parent: {} } },
    { ...ctx, conversation: { space: { type: "shared" } } },
    { ...ctx, session: { auth: { current: { ...principal, issuer: "other" } } } },
    { ...ctx, session: { auth: { current: { ...principal, principalId: "other" } } } },
  ]) {
    assert.equal(await shipping(denied), null);
    assert.equal(await connectors(denied), null);
  }
  const execution = { session: { ...ctx.session, turn: { id: "turn" } } };
  assert.equal((await tools.report_handoff.execute({ summary: "Done" }, execution)).status, "ok");
  execution.session.turn.id = "next";
  await assert.rejects(tools.merge_pr.execute({ ...repo, pullNumber: 7 }, execution));
  for (const override of [{ mode: "auto", inline: false }, { mode: "researcher" }, { mode: "updates" }]) {
    const profile = state.profile;
    state.profile = { ...profile, ...override };
    const discovered = await shipping(ctx);
    assert.deepEqual(Object.keys(discovered).sort(), Object.keys(tools).sort());
    for (const tool of Object.values(discovered)) assert.equal(tool.deferred, true);
    assert.deepEqual(Object.keys(await connectors(ctx)).sort(), ["betterstack", "expo", "neon"]);
    assert.equal((await discovered.report_handoff.execute({ summary: "Hi" }, ctx)).status, "ok");
    state.profile = profile;
  }
  for (const override of [{ external: true }, { plan: true }]) {
    const profile = state.profile;
    state.profile = { ...profile, ...override };
    assert.equal(await shipping(ctx), null);
    await assert.rejects(tools.report_handoff.execute({ summary: "Hi" }, ctx));
    state.profile = profile;
  }
  state.profile.fileTurnId = "file";
  state.profile.integrations = [];
  assert.equal(await shipping(ctx), null);
  assert.equal(await connectors(ctx), null);
  delete state.profile.fileTurnId;
  state.profile.integrations = ["github"];
  const limited = await shipping(ctx);
  assert.ok(limited.merge_pr);
  assert.ok(!limited.deploy_vercel && !limited.run_with_env && !limited.list_expo_projects);
  assert.equal(await vercel(ctx), null);
  await assert.rejects(limited.ensure_ship_access.execute(repo, ctx));
  assert.equal((await limited.ensure_ship_access.execute({ ...repo, checkVercel: false }, ctx)).status, "ok");
  state.allowed = new Set();
  await assert.rejects(tools.merge_pr.execute({ ...repo, pullNumber: 1 }, ctx), /disabled/);
  assert.deepEqual(state.tokens, []);
  process.env.PEARL_INLINE_MODES = "";
  assert.ok(await shipping(ctx));
});

test("MCP keeps original names, filters, approvals and read-only Vercel fallback", async (t) => {
  const group = await connectors(ctx);
  assert.deepEqual(Object.keys(group).sort(), ["betterstack", "expo", "neon"]);
  const ship = await vercel(ctx);
  assert.deepEqual(ship.tools.allow, CONNECTION_VERCEL_ALLOWLIST);
  for (const [name, conn] of Object.entries({ ...group, vercel: ship })) {
    assert.equal(conn[Symbol.for("eve.connection-protocol")], "mcp");
    const write = CONNECTION_WRITE_TOOLS[name][0];
    assert.ok(conn.tools.allow.includes(write));
    const request = tool => conn.approval.request({ ...ctx, toolName: `${name}__${tool}` });
    assert.equal(await request(write), "user-approval");
    assert.equal(await request(CONNECTION_READONLY_ALLOWLISTS[name][0]), "not-applicable");
    state.allowed = new Set();
    assert.equal(await request(write), "denied");
    state.allowed = null;
  }
  state.profile.integrations = ["expo", "neon"];
  delete process.env.NEON_CONNECTOR;
  assert.deepEqual(Object.keys(await connectors(ctx)), ["expo"]);
  state.profile.integrations = null;
  state.profile.mode = "auto";
  state.profile.inline = false;
  assert.deepEqual((await vercel(ctx)).tools.allow, CONNECTION_VERCEL_ALLOWLIST);
  process.env.NEON_CONNECTOR = "neon/fixture";
  const neon = (await connectors(ctx)).neon;
  assert.ok(neon.tools.allow.includes("get_project_consumption"));
  assert.equal(await neon.approval.request({ ...ctx, toolName: "neon__get_project_consumption" }), "not-applicable");
  assert.equal(await neon.approval.request({ ...ctx, turn: { id: "next" }, toolName: "neon__get_project_consumption" }), "denied");
  state.profile.plan = true;
  t.mock.method(turnClientIntent, "get", () => ({ mode: "plan" }));
  assert.equal((await ship.approval.request({ ...ctx, toolName: "vercel__create_deployment" })).type, "denied");
  assert.ok((await connectors(ctx)).neon);
  const shared = { ...ctx, conversation: { space: { type: "shared" } } };
  assert.deepEqual((await vercel(shared)).tools.allow, CONNECTION_READONLY_ALLOWLISTS.vercel);
});

test("deployment uses the checked-out directory, approval and a temporary firewall lease", async () => {
  const tools = await shipping(ctx);
  for (const name of ["merge_pr", "deploy_vercel", "run_with_env", "publish_dev_server"]) {
    assert.equal(await tools[name].approval.request(ctx), "user-approval");
  }
  const deploy = tools.deploy_vercel;
  assert.equal(deploy.inputSchema.parse(repo).target, "preview");
  assert.equal(deploy.inputSchema.safeParse({ ...repo, workingDirectory: "../other" }).success, false);
  const input = { ...repo, workingDirectory: "web", target: "production" };
  assert.match(deploy.approval.prompt({ input }), /Production deploy org\/site/);
  const results = await Array.fromAsync(deploy.execute(input, ctx));
  assert.deepEqual(results.map(r => r.state), ["starting", "building"]);
  assert.equal(results.at(-1).url, "https://test.vercel.app");
  assert.equal(results.at(-1).projectId, "prj_1");
  assert.deepEqual(state.opened, [["chat", "org/site"]]);
  assert.equal(state.paths[0], `${CODE_REPO_DIR}/web/.vercel/project.json`);
  const cli = state.commands.at(-1);
  assert.equal(cli.cwd, `${CODE_REPO_DIR}/web`);
  assert.ok(cli.args.includes("--prod") && cli.args.includes("--no-wait"));
  assert.ok(!JSON.stringify([state.commands, results]).includes("fixture-vercel-token"));
  const rule = state.policies[0].allow["api.vercel.com"][0];
  assert.equal(rule.match.headers[0].value.exact, `Bearer ${cli.env.VERCEL_TOKEN}`);
  assert.equal(rule.transform[0].headers.authorization, "Bearer fixture-vercel-token");
  assert.deepEqual(state.policies[1].allow["api.vercel.com"], []);
});

test("deployment submission failure never retries or leaks an SDK error and restores baseline", async () => {
  const { deploy_vercel } = await shipping(ctx);
  const run = state.sandbox.runCommand;
  state.sandbox.runCommand = async options => {
    const result = await run(options);
    if (options.cmd === "node") throw new Error("fixture-vercel-token");
    return result;
  };
  await assert.rejects(Array.fromAsync(deploy_vercel.execute({ ...repo, target: "preview" }, ctx)),
    /^Error: Could not confirm Vercel submission/);
  assert.equal(state.commands.filter(c => c.cmd === "node").length, 1);
  assert.ok(!state.commands.at(-1).args.includes("--prod"));
  assert.deepEqual(state.policies.at(-1).allow["api.vercel.com"], []);
});

test("a failed restore stops the sandbox; cancellation cannot cancel cleanup", async () => {
  const { deploy_vercel } = await shipping(ctx);
  let stopped = false;
  state.sandbox.stop = async () => { stopped = true; };
  state.sandbox.update = async ({ networkPolicy }, options) => {
    if (!networkPolicy.allow["api.vercel.com"].length) {
      assert.equal(options?.signal, undefined);
      throw new Error("fixture-vercel-token");
    }
  };
  await assert.rejects(Array.fromAsync(deploy_vercel.execute({ ...repo, target: "preview" }, ctx)),
    /^Error: Could not restore the Code network policy/);
  assert.equal(stopped, true);
});

test("merge, logs and preview checks delegate to the child implementations using the current principal", async () => {
  const tools = await shipping(ctx);
  const requests = [];
  state.fetch = async (url, options) => {
    requests.push({ url, ...options });
    if (url.endsWith("/pulls/7")) {
      return Response.json({ title: "Change", head: { sha: "a".repeat(40) }, mergeable_state: "clean", draft: false });
    }
    if (url.endsWith(`/commits/${"a".repeat(40)}/status`)) return Response.json({ state: "success" });
    if (url.includes("/check-runs")) return Response.json({ check_runs: [{ name: "unit", status: "completed", conclusion: "success" }] });
    if (url.endsWith("/pulls/7/merge")) return Response.json({ merged: true, sha: "merged" });
    if (url.includes("/deployments/")) return Response.json([{ text: "MY_KEY=hidden" }]);
    if (url === "https://test.vercel.app") return new Response("OK");
    assert.fail("Unexpected provider request");
  };
  const merge = await tools.merge_pr.execute({ ...repo, pullNumber: 7, sha: "a".repeat(40) }, ctx);
  assert.equal(merge.sha, "merged");
  const action = requests.at(-1);
  assert.equal(action.method, "PUT");
  assert.equal(action.headers.Authorization, "Bearer fixture-github-token");
  assert.equal(JSON.parse(action.body).merge_method, "squash");
  const logs = await tools.deployment_logs.execute({ deploymentId: "dpl_1" }, ctx);
  assert.deepEqual(logs.lines, ["MY_KEY=[redacted]"]);
  assert.equal(requests.at(-1).headers.Authorization, "Bearer fixture-vercel-token");
  const preview = await tools.preview_check.execute({ url: "https://test.vercel.app" }, ctx);
  assert.equal(preview.httpStatus, 200);
  assert.deepEqual(state.tokens, ["user", "user"]);
  assert.deepEqual(state.opened, []);
});

test("environment command shares child refusals, per-process injection and redaction", async () => {
  const { run_with_env: tool } = await shipping(ctx);
  const input = {
    repoFullName: "org/site", names: ["MY_KEY"], target: "preview", projectId: "prj_1",
    command: "pnpm test", workingDirectory: "web",
  };
  assert.match(tool.approval.prompt({ input }), /MY_KEY[\s\S]*org\/site\/web/);
  assert.equal((await tool.execute({ ...input, command: "printenv" }, ctx)).status, "error");
  assert.deepEqual(state.tokens, []);
  state.fetch = async () => Response.json({ envs: [{ key: "MY_KEY", target: ["preview"], value: "private-value" }] });
  const result = await tool.execute(tool.inputSchema.parse(input), ctx);
  assert.equal(result.stdout, "hello [redacted]");
  assert.equal(result.stderr, "[redacted]");
  assert.deepEqual(state.commands.at(-1).env, { MY_KEY: "private-value" });
  assert.equal(state.commands.at(-1).cwd, `${CODE_REPO_DIR}/web`);
  assert.deepEqual(state.tokens, ["user"]);
  const child = await childEnv.execute(input, {
    ...ctx, getSandbox: async () => ({ run: () => ({ exitCode: 0, stdout: "child", stderr: "" }) }),
  });
  assert.equal(child.stdout, "child");
});

test("Project Code refuses to put provider secrets in its shared shell", async () => {
  state.codeScope = { manifest: {} };
  const { run_with_env: tool } = await shipping(ctx);
  const input = {
    repoFullName: "org/site", names: ["MY_KEY"], target: "preview", projectId: "prj_1", command: "pnpm test",
  };
  await assert.rejects(tool.execute(tool.inputSchema.parse(input), ctx), /cannot put Vercel secrets/);
  assert.deepEqual(state.tokens, []);
  assert.deepEqual(state.commands, []);
});

test("preview and Expo pins attach to the root chat, handoff returns a receipt, child keeps its sandbox", async () => {
  const tools = await shipping(ctx);
  const input = { repoFullName: "org/site", workingDirectory: "web" };
  const preview = await tools.publish_dev_server.execute(input, ctx);
  assert.equal(preview.url, "https://test-5173.vercel.run");
  assert.equal(state.commands.find(command => command.cmd === "pnpm").detached, true);
  assert.equal(state.commands.at(-1).cwd, `${CODE_REPO_DIR}/web`);
  assert.equal((await tools.list_expo_projects.execute({}, ctx)).username, "user");
  await tools.pin_expo_preview.execute({ ...repo, previewUrl: "https://expo.dev/test" }, ctx);
  assert.deepEqual(state.pins.map(([id, pin]) => [id, pin.kind]), [
    ["chat", "dev-server"], ["chat", "expo-simulator"],
  ]);
  const receipt = await tools.report_handoff.execute({ summary: "Done", preview: { url: preview.url } }, ctx);
  assert.equal(receipt.handoff.preview.url, preview.url);
  const child = await childPreview.execute(input, {
    ...ctx, getSandbox: async () => ({
      readTextFile: async () => "{}", run: () => ({ exitCode: 0 }), domain: () => "child.vercel.run",
    }),
  });
  assert.equal(child.url, "https://child.vercel.run");
  assert.deepEqual(state.opened, [["chat", "org/site"]]);
});

test("unresponsive dev servers are stopped and never pinned", async () => {
  let killed = false;
  state.sandbox.runCommand = async options => options.detached
    ? { kill: async () => { killed = true; } }
    : commandOutput("", "", 1);
  const { publish_dev_server } = await shipping(ctx);
  await assert.rejects(publish_dev_server.execute({ repoFullName: "org/site" }, ctx), /did not respond/);
  assert.ok(killed);
  assert.deepEqual(state.pins, []);
});
