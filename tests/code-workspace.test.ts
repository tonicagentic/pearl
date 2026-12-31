import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { inlineCodeResult } from "../lib/chat/inline-code-result.ts";

// Load the real eve tools and policies. Stub every provider, including the
// Sandbox constructor, so no environment variables or credentials are used.
const stub = `data:text/javascript,${encodeURIComponent(`
  export const state = {};
  export const listBuiltinSpecialistIntegrationAllowlist = async () => state.allowed;
  export const getChatLinkByEveSessionId = async () => state.chat;
  export const getChatCodeWorkspace = async (userId, chatId) =>
    userId === state.chat.userId && chatId === state.chat.id
      ? state.code ?? { sessionId: "session", manifest: null } : null;
  export const markProjectCodeProvisioned = async () => {
    state.code.manifest = { ...state.code.manifest, provisioned: true };
    return true;
  };
  export const Drive = {
    getOrCreate: async options => { state.folderDrives.push(options.name); return options; },
  };
  export const authorizeCodeManifest = async () => {
    if (state.revoked) throw state.revoked;
    return { defaultEnvironment: "local", cloudVcpus: 2, cloudTimeoutMinutes: 30 };
  };
  export const getChatProjectId = async () => state.project;
  export const PROJECT_DRIVE_MOUNT = "/workspace/drive";
  export const ensureProjectDrive = async scope => { state.drive = scope; return "drive1"; };
  export const getSandboxSettings = async () => ({ coderVcpus: 8, coderTimeoutMinutes: 30 });
  export const getCoderSettings = async () => ({ pushApproval: state.approval });
  export const assertCloudSandboxAccess = async id => { state.cloudSandboxUserId = id; };
  export const getGithubUserToken = async id => { state.tokens.push(id); return "fixture-secret"; };
  export const noteSandboxOpened = entry => state.open.push(entry);
  export const noteSandboxStopped = async entry => state.closed.push(entry.sandboxId);
  export const isDatabaseConfigured = () => true;
  export const db = { select: () => ({ from: () => ({ where: async () => state.rows }) }) };
  export const Sandbox = {
    getOrCreate: async options => {
      state.options.push(options);
      state.vm.name = options.name;
      if (state.options.length === 1) await options.onCreate(state.vm);
      else if (state.resume) await options.onResume(state.vm);
      return state.vm;
    },
    get: async options => {
      state.get.push(options);
      if (options.resume) {
        if (state.expired) throw Object.assign(new Error("snapshot not found"), { response: { status: 410 } });
        if (state.resume) {
          state.resume = false;
          await options.onResume(state.vm);
        }
        return state.vm;
      }
      return {
        status: "running",
        stop: async () => { state.stopped = true; },
        delete: async opts => state.deleted.push(opts),
      };
    },
  };
`)}`;
const mocked = new Set([
  "@/lib/builtin-specialists/prefs", "@/lib/db/queries", "@/lib/db/projects", "@/lib/db/client",
  "@/lib/project-drive", "@/lib/billing/sandbox-meter", "@/lib/sandbox/store",
  "@/lib/billing/cloud-sandbox",
  "@/lib/connections/tokens", "@/lib/coder/settings-store", "@/lib/db/project-code", "@vercel/sandbox",
]);
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return mocked.has(name) ? { shortCircuit: true, url: stub } : next(name, ctx);
  },
});
const rollout = process.env.PEARL_INLINE_MODES;
process.env.PEARL_INLINE_MODES = "coder";
after(() => {
  hooks.deregister();
  if (rollout === undefined) delete process.env.PEARL_INLINE_MODES;
  else process.env.PEARL_INLINE_MODES = rollout;
});
const { state } = await import(stub);
const { workProfile } = await import("../agent/lib/work-mode.ts");
const { getCodeWorkspace, workspaceName, CODE_REPO_DIR, closeCodeWorkspaces } =
  await import("../lib/coder/workspace.ts");
const { codeRootDirectory, codeFolderDrive, ProjectCodeError } = await import("../lib/coder/project-code-model.ts");
const group = (await import("../agent/tools/repo.ts")).default[Symbol.for("eve.dynamic")];
const principal = { principalId: "owner", principalType: "user", issuer: "better-auth" };
const ctx = {
  session: { id: "session", auth: { current: principal } },
  abortSignal: new AbortController().signal,
  getSandbox: assert.fail,
};
const repo = "acme/widget";
const sha = "a".repeat(40);
const input = { repo, branch: "fix/widget", sha };
const draft = { ...input, base: "trunk", title: "Fix", body: "Tested locally." };
const command = (exitCode: number, stdout = "") => ({ exitCode, stdout: async () => stdout });

beforeEach(t => {
  Object.assign(state, {
    profile: { mode: "coder", inline: true, plan: false, userId: "owner" },
    allowed: new Set(["github"]), chat: { id: "chat", userId: "owner" }, project: "project",
    approval: "ask", options: [], open: [], closed: [], tokens: [], rows: [],
    get: [], deleted: [], requests: [], policies: [], git: [], commands: [],
    prepared: true, resume: false, failure: false, head: sha, remote: sha, stopped: false,
    code: null, drive: undefined, folderDrives: [], checkedOut: new Set(), revoked: null, expired: false,
  });
  t.mock.method(workProfile, "get", () => state.profile);
  const session = {
    async update({ networkPolicy }) { state.policies.push(networkPolicy); },
    async runCommand(params) {
      state.git.push(params);
      if (state.failure) throw new Error("fixture-secret");
      if (state.code) state.checkedOut.add(params.args.at(-2));
      state.prepared = true;
      return command(0);
    },
  };
  state.vm = {
    currentSession: () => session,
    stop: async () => { state.stopped = true; },
    async runCommand(params) {
      state.commands.push(params);
      if (params.args[2] === "prepare") return command(state.prepared ? 0 : 10);
      if (params.args[2] === "check-root") return command(state.checkedOut.has(params.args[3]) ? 0 : 10);
      if (params.cmd === "bash" && params.args[1]?.includes("pearl-code-pnpm")) return command(0);
      if (params.cmd === "git") return command(0, state.head);
      if (params.cmd === "python3") {
        // Run just the fixed file helper in an isolated local fixture; no
        // commands from the model, or git/remote operations, are executed.
        const bytes = Buffer.concat(await params.stdin.toArray());
        const result = spawnSync("python3", [...params.args.slice(0, -1), state.dir], {
          input: bytes, encoding: "utf8",
        });
        return command(result.status, result.stdout);
      }
      return command(7, "GITHUB_TOKEN=fixture-secret");
    },
  };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const create = url === "https://api.github.com/user/repos";
    assert.ok(create || url.startsWith(`https://api.github.com/repos/${repo}`));
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.authorization, "Bearer fixture-secret");
    state.requests.push({ url, body: init.body && JSON.parse(init.body) });
    if (create) return Response.json({ full_name: repo, private: true });
    if (url.includes("/git/ref/")) return Response.json({ object: { sha: state.remote } });
    if (url.endsWith("/pulls")) return Response.json({ number: 12, html_url: `https://github.com/${repo}/pull/12` });
    return Response.json({ default_branch: "trunk", permissions: { push: true } });
  });
});

test("Code tools recheck ownership and provider at execution, even after discovery", async () => {
  const tools = await group(ctx);
  assert.equal(state.options.length, 0);
  state.profile.mode = "auto";
  state.profile.inline = false;
  const discovered = await group(ctx);
  assert.deepEqual(Object.keys(discovered), Object.keys(tools));
  for (const tool of Object.values(discovered)) assert.equal(tool.deferred, true);
  state.profile.mode = "coder";
  state.profile.inline = true;
  state.profile.plan = true;
  assert.equal(await group(ctx), null);
  for (const tool of Object.values(tools)) {
    assert.equal(tool.availableInSubagents, false);
    await assert.rejects(tool.execute({ ...draft, path: "file.ts" }, ctx), /Plan mode/);
  }
  state.profile.plan = false;
  state.allowed.clear();
  await assert.rejects(tools.repo_shell.execute({ repo, command: "pwd" }, ctx), /github is disabled/);
  state.allowed.add("github");
  state.chat.userId = "other";
  await assert.rejects(getCodeWorkspace(ctx, repo), /No chat linked/);
  await assert.rejects(getCodeWorkspace({ ...ctx, session: { ...ctx.session, parent: {} } }, repo), /private/);
  assert.deepEqual(state.tokens, []);
  assert.deepEqual(state.options, []);
});

test("explicit Bash blocks discovery, stale dispatch and legacy fallback, even in coder mode", async () => {
  const tools = await group(ctx);
  state.profile.sandbox = "bash";
  assert.equal(await group(ctx), null);
  await assert.rejects(tools.repo_shell.execute({ repo, command: "pwd" }, ctx), /Cloud Bash/);
  assert.equal(await tools.repo_push.approval.request(ctx), "denied");
  delete state.profile.sandbox;
  state.code = { sessionId: ctx.session.id, manifest: { version: 1, kind: "bash", projectId: null, roots: [] } };
  await assert.rejects(getCodeWorkspace(ctx, repo), /Cloud Bash/);
  assert.deepEqual(state.options, []);
  assert.deepEqual(state.tokens, []);
});

test("standalone profiles provision once without executing an unreviewed recipe or mounting a project Drive", async () => {
  const id = "70cbe028-41ef-41dc-b0c6-11e730ed0899";
  const root = { id, kind: "repo", repo, ref: "main", alias: "Widget", grantId: "grant" };
  state.code = {
    projectId: null, workMode: "coder", kind: "chat", sessionId: ctx.session.id,
    manifest: { version: 1, kind: "code", projectId: null, profileId: id, roots: [root], setup: ["pnpm install"] },
  };
  const tools = await group(ctx);
  assert.equal((await tools.code_workspace_roots.execute({}, ctx)).roots[0].repo, repo);
  assert.equal(state.options.length, 0);
  await assert.rejects(getCodeWorkspace(ctx, "acme/other"), /not selected/);
  await getCodeWorkspace(ctx, repo);
  await getCodeWorkspace(ctx, repo);
  assert.equal(state.options.length, 1);
  assert.deepEqual(state.options[0].mounts, {});
  assert.equal(state.drive, undefined);
  assert.equal(state.git.length, 1);
  assert.equal(state.commands.some(call => call.args.includes("pnpm install")), false);
  state.expired = true;
  await assert.rejects(getCodeWorkspace(ctx, repo), /expired/);
  assert.equal(state.options.length, 1);
});

test("sandbox names isolate the session, owner, project and canonical repository", () => {
  const name = workspaceName("owner", "session", null, repo);
  assert.match(name, /^pearl-code-[a-f0-9-]+$/);
  assert.ok(name.length <= 63);
  assert.equal(name, workspaceName("owner", "session", null, "Acme/Widget"));
  assert.equal(new Set([
    name, workspaceName("other", "session", null, repo), workspaceName("owner", "new", null, repo),
    workspaceName("owner", "session", "project", repo), workspaceName("owner", "session", null, "other/widget"),
  ]).size, 5);
  for (const bad of ["../repo", "foo/..", "https://github.com/a/b", "a/b?x", "a/foo/bar"]) {
    assert.throws(() => workspaceName("owner", "session", null, bad));
  }
});

test("lazy checkout, scoped read policy, settings, Drive and metering survive resume", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-15T12:00:00Z") });
  state.prepared = false;
  await Promise.all([getCodeWorkspace(ctx, repo), getCodeWorkspace(ctx, repo)]);
  assert.equal(state.cloudSandboxUserId, "owner");
  const options = state.options[0];
  assert.equal(options.persistent && options.resume, true);
  assert.equal(options.timeout, 1_800_000);
  assert.equal(options.resources.vcpus, 8);
  assert.deepEqual(state.drive, { userId: "owner", projectId: "project" });
  assert.deepEqual(options.mounts["/workspace/drive"], { drive: "drive1", mode: "read-write" });
  assert.deepEqual(state.open, [{
    sandboxId: options.name, userId: "owner", vcpus: 8, label: "coder",
    billableUntil: new Date("2026-12-15T12:30:00Z"),
  }]);
  assert.equal(state.git.length, 1);
  assert.deepEqual(state.tokens, ["owner"]);
  const rules = state.policies[0].allow["github.com"];
  assert.equal(rules[1].match.path.exact, "/acme/widget.git/git-upload-pack");
  assert.deepEqual(rules[1].match.method, ["POST"]);
  assert.ok(state.git[0].env.GIT_CONFIG_VALUE_0.endsWith(rules[1].match.headers[0].value.exact));
  assert.deepEqual(state.policies[1], options.networkPolicy);
  assert.doesNotMatch(JSON.stringify([state.git, options]), /fixture-secret|Basic /);
  state.resume = true;
  state.vm.expiresAt = new Date("2026-12-15T16:20:00Z");
  await getCodeWorkspace(ctx, repo);
  assert.equal(state.git.length, 1);
  assert.equal(state.open.length, 2);
  assert.equal(state.open[1].billableUntil, state.vm.expiresAt);
  assert.deepEqual(state.closed, [options.name]);
});

test("a real local clone keeps uncommitted edits and passes its test after reattach", async t => {
  for (const bin of ["git", "bash", "python3"]) {
    if (spawnSync(bin, ["--version"]).error) return t.skip(`${bin} not installed`);
  }
  const root = await mkdtemp(join(tmpdir(), "pearl-code-smoke-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const origin = join(root, "origin");
  state.dir = join(root, "work");
  state.prepared = false;
  const local = (cwd, cmd, args) => {
    const result = spawnSync(cmd, args, {
      cwd, encoding: "utf8", timeout: 10000,
      env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file" },
    });
    assert.equal(result.status, 0, result.stderr);
    return command(0, result.stdout);
  };
  local(root, "git", ["init", "-q", origin]);
  await writeFile(join(origin, "check.py"), "answer = 0\nassert answer == 42\n");
  local(origin, "git", ["add", "check.py"]);
  local(origin, "git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "Fixture"]);

  // Only the transport and VM are substitutes. Run the actual file helper,
  // status command and bounded test shell against a disposable Git worktree.
  state.vm.currentSession().runCommand = async ({ args }) => {
    assert.equal(args.at(-2), `https://github.com/${repo}.git`);
    assert.equal(state.prepared, false, "resume must not reclone");
    state.prepared = true;
    return local(root, "git", ["clone", "-q", origin, state.dir]);
  };
  const original = state.vm.runCommand;
  state.vm.runCommand = params => {
    if (params.cwd !== CODE_REPO_DIR) return original(params);
    assert.equal(params.cmd, "bash");
    return local(state.dir, params.cmd, params.args);
  };
  const tools = await group(ctx);
  assert.equal((await tools.repo_checkout.execute({ repo }, ctx)).exitCode, 0);
  await tools.repo_edit.execute({ repo, path: "check.py", oldText: "= 0", newText: "= 42" }, ctx);
  state.resume = true;
  const resumed = await tools.repo_checkout.execute({ repo }, ctx);
  assert.match(resumed.output, / M check\.py/);
  const check = await tools.repo_shell.execute({ repo, command: "python3 check.py" }, ctx);
  assert.equal(check.exitCode, 0);
  assert.equal(new Set(state.options.map(option => option.name)).size, 1);
});

test("an interrupted policy lease is cleared before executing ordinary repo commands", async () => {
  state.vm.currentSession().networkPolicy = {
    allow: { "github.com": [{ transform: [{ headers: { authorization: "redacted" } }] }] },
  };
  await getCodeWorkspace(ctx, repo);
  assert.deepEqual(state.policies, [state.options[0].networkPolicy]);
  assert.deepEqual(state.tokens, []);
});

test("credential failures restore the baseline or stop, and never disclose request data", async () => {
  state.failure = true;
  state.prepared = false;
  await assert.rejects(getCodeWorkspace(ctx, repo), { message: /^Git clone failed\.[^:]*rules\.$/ });
  assert.deepEqual(state.policies.at(-1), state.options[0].networkPolicy);
  assert.deepEqual(state.closed, [state.options[0].name]);
  state.stopped = false;
  state.vm.currentSession().update = async ({ networkPolicy }) => {
    if (!networkPolicy.allow["github.com"].length) throw new Error("fixture-secret");
  };
  await assert.rejects(getCodeWorkspace(ctx, repo), /Could not restore/);
  assert.equal(state.stopped, true);
});

test("file actions reject traversal, links, duplicate creates and ambiguous edits", async t => {
  if (spawnSync("python3", ["--version"]).error) return t.skip("python3 not installed");
  state.dir = await mkdtemp(join(tmpdir(), "pearl-code-test-"));
  t.after(() => rm(state.dir, { force: true, recursive: true }));
  const { repo_read: read, repo_edit: edit } = await group(ctx);
  for (const path of ["../file", ".git/config", ".env.local", "/tmp/file", "dir/../../file"]) {
    await assert.rejects(read.execute({ repo, path }, ctx), /relative repo path/);
  }
  const file = { repo, path: "src/test.py" };
  await edit.execute({ ...file, newText: "a\na\nb" }, ctx);
  await assert.rejects(edit.execute({ ...file, newText: "replace" }, ctx), /new file/);
  await assert.rejects(edit.execute({ ...file, oldText: "a", newText: "c" }, ctx), /exactly once/);
  await edit.execute({ ...file, oldText: "b", newText: "c" }, ctx);
  assert.equal((await read.execute({ ...file, startLine: 2 }, ctx)).text, "a\nc");
  await symlink("src", join(state.dir, "link"));
  await assert.rejects(read.execute({ repo, path: "link/test.py" }, ctx), /symlinks/);
});

test("shell/test executes only on the named checkout with bounded timeout and redacted output", async () => {
  const { repo_shell } = await group(ctx);
  await assert.rejects(repo_shell.execute({ repo, command: "git push origin main" }, ctx), /repo_push/);
  await assert.rejects(repo_shell.execute({ repo, command: "git fetch origin main" }, ctx), /repo_sync/);
  assert.deepEqual(state.options, []);
  const result = await repo_shell.execute({ repo, command: "pnpm test", timeoutMs: 3000 }, ctx);
  const call = state.commands.at(-1);
  assert.equal(call.cwd, CODE_REPO_DIR);
  assert.equal(call.args.at(-1), "pnpm test");
  assert.equal(call.timeoutMs, 3000);
  assert.equal(result.exitCode, 7);
  assert.doesNotMatch(result.output, /fixture-secret/);
  assert.deepEqual(state.tokens, []);
});

test("creating a private repo requires explicit approval without opening a VM", async () => {
  const { repo_create: create } = await group(ctx);
  state.approval = "auto";
  assert.equal(await create.approval.request(ctx), "user-approval");
  assert.equal(create.inputSchema.safeParse({ name: repo }).success, false);
  assert.equal(create.inputSchema.safeParse({ name: "widget", private: false }).success, false);
  assert.equal((await create.execute({ name: "widget" }, ctx)).repo, repo);
  assert.deepEqual(state.requests[0].body, { name: "widget", private: true, auto_init: true });
  assert.deepEqual(state.options, []);
});

test("push approvals bind the feature branch and commit; neither default branch nor stale HEAD can publish", async () => {
  const { repo_push: push } = await group(ctx);
  assert.equal(await push.approval.request(ctx), "user-approval");
  state.approval = "auto";
  assert.equal(await push.approval.request(ctx), "not-applicable");
  assert.match(push.approval.prompt({ input }), /acme\/widget:fix\/widget/);
  for (const branch of ["main", "MASTER", "refs/heads/test", "a:b", "--force", "a/../x", "a;pwd"]) {
    assert.equal(push.inputSchema.safeParse({ ...input, branch }).success, false);
  }
  assert.equal(push.inputSchema.safeParse(draft).success, false);
  await assert.rejects(push.execute({ ...input, branch: "trunk" }, ctx), /default branch/);
  await assert.rejects(push.execute({ ...input, sha: "b".repeat(40) }, ctx), /HEAD changed/);
  assert.deepEqual(state.git, []);
  assert.equal((await push.execute(input, ctx)).sha, sha);
  assert.deepEqual(state.git[0].args.slice(-4), [`https://github.com/${repo}.git`, CODE_REPO_DIR, sha, input.branch]);
  assert.doesNotMatch(JSON.stringify(state.git), /fixture-secret|Basic |--force/);
  assert.equal(state.policies[0].allow["github.com"][1].match.path.exact, "/acme/widget.git/git-receive-pack");
  assert.deepEqual(state.policies[1], state.options[0].networkPolicy);
});

test("draft PR is independently approved and pinned to the pushed commit", async () => {
  const { repo_draft_pr: pr } = await group(ctx);
  assert.equal(await pr.approval.request(ctx), "user-approval");
  state.remote = "b".repeat(40);
  await assert.rejects(pr.execute(draft, ctx), /Remote branch changed/);
  assert.ok(state.requests.every(request => !request.body));
  state.remote = sha;
  const result = await pr.execute(draft, ctx);
  assert.equal(result.number, 12);
  const card = inlineCodeResult({ toolName: "repo_draft_pr", result });
  assert.equal(card?.kind, "receipt");
  assert.deepEqual(card.handoff.pullRequest, {
    url: `https://github.com/${repo}/pull/12`, number: 12, title: draft.title, draft: true,
  });
  assert.deepEqual(state.requests.at(-1).body, {
    head: input.branch, base: "trunk", title: draft.title, body: draft.body, draft: true,
  });
  assert.deepEqual(state.git, []);
  assert.deepEqual(state.options, []);
});

test("session cleanup finds only its durable meters, without opening or resuming a workspace", async () => {
  const name = workspaceName("owner", "session", null, repo);
  state.rows = [{ name }, { name: workspaceName("owner", "other", null, repo) }];
  await closeCodeWorkspaces("session");
  assert.deepEqual(state.get, [{ name, resume: false }]);
  assert.deepEqual(state.deleted, [{ deleteOrphanSnapshots: true }]);
  assert.deepEqual(state.closed, [name]);
  assert.deepEqual(state.options, []);
});

test("Project Code provisions two repos simultaneously, scopes the Drive, and resumes without recloning", async () => {
  const first = { id: "70cbe028-41ef-41dc-b0c6-11e730ed0899", kind: "repo", repo, ref: "main", alias: "Widget", grantId: "one" };
  const second = { id: "4fbb6c74-a35f-42c6-93cc-836fa88a0e73", kind: "repo", repo: "acme/service", ref: "release/v2", alias: "Service", grantId: "two" };
  const folder = { id: "384d17b2-77cd-4af5-b8e8-615e243a0791", kind: "folder", alias: "Notes" };
  state.code = {
    projectId: "project", workMode: "coder", kind: "chat", sessionId: ctx.session.id,
    manifest: { projectId: "project", roots: [first, second, folder] },
  };
  const tools = await group(ctx);
  const checkout = await tools.repo_checkout.execute({ repo }, ctx);
  assert.equal(checkout.directory, codeRootDirectory(first));
  assert.equal(state.commands.at(-1).cwd, codeRootDirectory(first));
  assert.deepEqual(state.git.map(call => call.args.slice(-3)), [
    [`https://github.com/${first.repo}.git`, codeRootDirectory(first), "main"],
    [`https://github.com/${second.repo}.git`, codeRootDirectory(second), "release/v2"],
  ]);
  assert.deepEqual(state.options[0].mounts, {
    [codeRootDirectory(folder)]: { drive: codeFolderDrive(folder), mode: "read-write" },
  });
  assert.deepEqual(state.options[0].resources, { vcpus: 2 });
  assert.equal(state.options[0].timeout, 1_800_000);
  assert.equal(state.drive, undefined);
  state.resume = true;
  await tools.repo_shell.execute({ repo: second.repo, command: "git status" }, ctx);
  assert.equal(state.commands.at(-1).cwd, codeRootDirectory(second));
  assert.equal(state.git.length, 2);
  assert.equal(new Set(state.options.map(option => option.name)).size, 1);
  await tools.code_workspace_shell.execute({ rootId: folder.id, command: "ls" }, ctx);
  assert.equal(state.commands.at(-1).cwd, codeRootDirectory(folder));
  assert.equal(state.git.length, 2);
  assert.equal(state.options.length, 1, "After provisioning, the named VM is only retrieved, never recreated");
  assert.equal(state.deleted.length, 0);
  assert.deepEqual((await tools.code_workspace_roots.execute({}, ctx)).roots.map(root => root.id), [first.id, second.id, folder.id]);
  await assert.rejects(tools.repo_shell.execute({ repo: "acme/unselected", command: "ls" }, ctx), /not selected/);
  state.expired = true;
  await assert.rejects(tools.repo_shell.execute({ repo, command: "ls" }, ctx), /snapshot is unavailable/);
  assert.equal(state.options.length, 1);
  assert.equal(state.deleted.length, 0);
  state.expired = false;
  state.revoked = new ProjectCodeError("A Project Code root was revoked.", 403);
  const commandCount = state.commands.length;
  await assert.rejects(tools.repo_shell.execute({ repo, command: "ls" }, ctx), /revoked/);
  assert.equal(state.commands.length, commandCount);
  assert.equal(state.stopped, true);
  assert.equal(state.get.at(-1).resume, false);
  assert.equal(state.closed.at(-1), state.options[0].name);
});

test("Project Code retries a failed checkout without replacing a completed sibling", async () => {
  const first = { id: "70cbe028-41ef-41dc-b0c6-11e730ed0899", kind: "repo", repo, ref: "main", alias: "Widget", grantId: "one" };
  const second = { id: "4fbb6c74-a35f-42c6-93cc-836fa88a0e73", kind: "repo", repo: "acme/service", ref: "main", alias: "Service", grantId: "two" };
  state.code = {
    projectId: "project", workMode: "coder", kind: "chat", sessionId: ctx.session.id,
    manifest: { projectId: "project", roots: [first, second] },
  };
  const session = state.vm.currentSession();
  const run = session.runCommand;
  const attempts: string[] = [];
  session.runCommand = params => {
    const dir = params.args.at(-2);
    attempts.push(dir);
    if (dir === codeRootDirectory(second) && attempts.length === 2) throw new Error("checkout interrupted");
    return run(params);
  };
  const tools = await group(ctx);
  await assert.rejects(tools.repo_checkout.execute({ repo }, ctx));
  assert.equal(state.code.manifest.provisioned, undefined);
  assert.equal(state.stopped, true);
  assert.deepEqual([...state.checkedOut], [codeRootDirectory(first)]);

  state.resume = true;
  await tools.repo_checkout.execute({ repo: second.repo }, ctx);
  assert.deepEqual(attempts, [codeRootDirectory(first), codeRootDirectory(second), codeRootDirectory(second)]);
  assert.equal(state.code.manifest.provisioned, true);
  assert.equal(new Set(state.options.map(option => option.name)).size, 1);
  assert.deepEqual(state.deleted, []);
});
