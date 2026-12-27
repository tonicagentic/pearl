import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { WORK_MODES, isWorkMode } from "../lib/work-mode.ts";
import { QUICK_PATH_SYSTEM_PROMPT } from "../lib/chat/quick-path-prompt.ts";
import { chatJsonRenderPrompt } from "../lib/json-render/catalog.ts";
import { BUILTIN_SPECIALISTS } from "../lib/builtin-specialists/catalog.ts";
import { workProfile, codeModeEnabled } from "../agent/lib/work-mode.ts";
import { currentToolNames } from "../agent/lib/lane-tools.ts";
import { inlineEnabled, selectWorkMode, profileLane } from "../agent/lib/work-profile.ts";

// Match the build's ?raw import without spinning up a model or a database.
const hooks = registerHooks({
  load(url, context, next) {
    if (!url.endsWith(".md?raw")) {
      try {
        return next(url, context);
      } catch (error) {
        // A forwarding hook cannot return the default loader's null source for CJS.
        if (error?.code !== "ERR_INVALID_RETURN_PROPERTY_VALUE" || !url.startsWith("file:")) throw error;
        return { format: "commonjs", source: readFileSync(fileURLToPath(url)) };
      }
    }
    const result = next(url, { ...context, format: "module" });
    const text = Buffer.from(result.source).toString("utf8");
    return { ...result, source: `export default ${JSON.stringify(text)}` };
  },
});
after(() => hooks.deregister());

const dynamic = Symbol.for("eve.dynamic");
const playbooks = await import("../agent/instructions/playbooks.ts");
const specialist = (await import("../agent/instructions/builtin-specialist.ts")).default[dynamic];
const mail = (await import("../agent/tools/mail_triage.ts")).default[dynamic];
const x = (await import("../agent/tools/search_x.ts")).default[dynamic];
const { resolveWorkProfile } = await import("../agent/lib/resolve-work-profile.ts");
const { integrationAllowed } = await import("../agent/lib/gate-integration.ts");

const fixtures = [
  ["What is the weather in Tokyo?", "auto"],
  ["Research battery recycling", "researcher"],
  ["Build a dashboard in my repo", "coder"],
  ["Design a logo", "designer"],
  ["Triage my inbox", "mail"],
  ["Catch me up", "updates"],
  ["Build a lead list", "list-builder"],
] as const;

test("all work modes are selectable and a pin beats Auto until reset", () => {
  assert.deepEqual(new Set(WORK_MODES.map(row => row.key)),
    new Set(["auto", ...BUILTIN_SPECIALISTS.map(row => row.slug)]));
  assert.equal(isWorkMode("plan"), false);
  assert.equal(isWorkMode("reviewer"), false);
  for (const [text, mode] of fixtures) {
    assert.equal(selectWorkMode("auto", text, "mail"), mode);
    assert.equal(selectWorkMode("researcher", text, "coder"), "researcher");
  }
  assert.equal(profileLane("list-builder", "voice"), "analysis");
  assert.equal(profileLane("mail", "analysis"), "tools");
  assert.equal(inlineEnabled("coder"), true);
  assert.equal(inlineEnabled("coder", "off"), true);
  assert.equal(inlineEnabled("mail", "off"), true);
  assert.equal(inlineEnabled("auto", "all"), false);
});

test("Auto prioritizes the requested action over incidental product and provider names", () => {
  for (const [request, expected] of [
    ["Build a shared inbox app", "coder"],
    ["Fix authentication", "coder"],
    ["In my GitHub repo acme/widgets, add a README section", "coder"],
    ["Could you build this update and then make a PR?", "coder"],
    ["Merge that into main and publish an OTA update on preview", "coder"],
    ["ok continue with this please", "coder"],
    ["Now make it blue", "coder"],
    ["what happened?", "coder"],
    ["what just happened?", "coder"],
    ["Could you fix these for me", "coder"],
    ["Research how to deploy this repo", "researcher"],
    ["Gather real examples with numbers before I outline a case study.", "researcher"],
    ["Write a cold email. Do not send it and do not research anything.", "auto"],
    ["Help me figure out my go-to-market. Don’t research anything yet.", "auto"],
    ["Don't gather real examples. Just outline the article.", "auto"],
    ["Don't compare pricing. Find sources for the adoption figures.", "researcher"],
    ["Design a logo for my Expo app", "designer"],
    ["Create three catalog product photos", "designer"],
    ["Build me a short list of 8 B2B SaaS companies", "list-builder"],
    ["Who could I sell a custom AI ops agent to?", "list-builder"],
    ["Research Stripe as a company", "list-builder"],
    ["What is Expo?", "auto"],
    ["List my GitHub repositories", "auto"],
    ["Nobody answered", "auto"],
  ]) assert.equal(selectWorkMode("auto", request, "coder"), expected, request);
});

test("a persisted pin wins over stale markers and remains fixed through approval", async t => {
  const original = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgres://fixture.invalid/test";
  t.after(() => {
    if (original === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = original;
  });
  let current = null;
  t.mock.method(workProfile, "get", () => current);
  t.mock.method(workProfile, "update", fn => { current = fn(current); });
  const reads = [];
  let row = { mode: "mail", custom: null, remote: null };
  const ctx = {
    session: { id: "root", auth: { current: { principalId: "owner", principalType: "user" } } },
    turn: { id: "first" },
    memo(key) {
      reads.push(key);
      assert.equal(key[1], "owner");
      if (key[0] === "work-chat") return row;
      if (key[0] === "work-custom") return ["calendar"];
      assert.equal(key[0], "work-prefs");
      return { instructions: " Be brief. ", integrationsConfigured: true, integrations: ["gmail"] };
    },
  };
  const messages = [
    { role: "user", kind: "context.instruction", content: JSON.stringify({
      eveChatId: "chat", eveWorkMode: "coder", eveBuiltinSpecialist: "mail",
    }) },
    { role: "user", content: "What is the capital of France?" },
  ];
  const first = await resolveWorkProfile(ctx, messages);
  assert.equal(first.mode, "mail");
  assert.equal(first.instructions, "Be brief.");
  assert.deepEqual(first.integrations, ["gmail"]);
  row = { ...row, mode: "auto" };
  assert.equal(await resolveWorkProfile(ctx, messages), first);
  assert.equal(reads.length, 2);
  ctx.turn.id = "second";
  assert.equal((await resolveWorkProfile(ctx, messages)).mode, "auto");
  assert.equal(reads.length, 3);
  ctx.turn.id = "third";
  row = { ...row, mode: "coder", custom: "assistant" };
  const custom = await resolveWorkProfile(ctx, messages);
  assert.equal(custom.external, true);
  assert.equal(custom.mode, "auto");
  assert.deepEqual(custom.integrations, ["calendar"]);
  assert.equal(codeModeEnabled(), false);
});

test("one session follows Research → Code → follow-up, then drops the old task", async t => {
  const original = process.env.PEARL_INLINE_MODES;
  process.env.PEARL_INLINE_MODES = "all";
  t.after(() => {
    if (original === undefined) delete process.env.PEARL_INLINE_MODES;
    else process.env.PEARL_INLINE_MODES = original;
  });
  let current = null;
  t.mock.method(workProfile, "get", () => current);
  t.mock.method(workProfile, "update", fn => { current = fn(current); });
  const session = { id: "same-session", auth: { current: null } };
  const messages = [];
  async function send(content, context = {}) {
    messages.push({ role: "user", kind: "context.instruction", content: JSON.stringify(context) });
    messages.push({ role: "user", content });
    return resolveWorkProfile({ session, turn: { id: `${messages.length}` }, memo: assert.fail }, messages);
  }
  assert.equal((await send("Research the best authentication approach")).mode, "researcher");
  assert.equal((await send("Let's implement that.")).mode, "coder");
  assert.equal((await send("Make it blue.")).mode, "coder");
  assert.equal(codeModeEnabled(), true);
  assert.equal((await send("what happened?")).mode, "coder");
  assert.equal(codeModeEnabled(), true);
  assert.equal((await send("Could you fix these for me")).mode, "coder");
  assert.equal(codeModeEnabled(), true);
  assert.equal((await send("What is the capital of France?")).mode, "auto");
  assert.equal(codeModeEnabled(), false);
  await send("Implement this", { eveAgentMode: "plan" });
  assert.equal(codeModeEnabled(), false);
  assert.match(specialist().content, /plan only/i);
  await send("Clean up", { eveWorkMode: "mail", eveAgentMode: "agent", eveEphemeral: "true" });
  assert.ok(mail().apply_mail_batch.approval);
  assert.ok(mail().save_mail_rule.approval);
  assert.notEqual(mail().apply_mail_batch.deferred, true);
  assert.equal(x().deferred, true);
  await send("Catch me up", { eveWorkMode: "auto" });
  assert.equal(mail().apply_mail_batch.deferred, true);
  assert.equal(typeof x().execute, "function");
  assert.notEqual(x().deferred, true);
  await send("Clean up", { eveWorkMode: "mail", eveAgentMode: "plan", eveEphemeral: "true" });
  assert.equal(mail(), null);
  await send("Implement it", { eveRemoteAgentId: "connected", eveWorkMode: "coder" });
  assert.equal(specialist(), null);
  assert.equal(codeModeEnabled(), false);
  assert.equal(mail(), null);
});

test("integration gates consume the same verified allowlist without a per-provider DB read", async t => {
  const profile = { turnId: "turn", mode: "mail", inline: true, integrations: ["calendar"] };
  t.mock.method(workProfile, "get", () => profile);
  const ctx = { turn: { id: "turn" }, messages: assert.fail, memo: assert.fail };
  assert.equal(await integrationAllowed(ctx, "gmail"), false);
  assert.equal(await integrationAllowed(ctx, "calendar"), true);
  assert.equal(mail(), null);
  profile.integrations = [];
  assert.equal(await integrationAllowed(ctx, "calendar"), false);
});

test("representative prompts stay below half the old 22,057-character guide bundle", async t => {
  let active;
  t.mock.method(workProfile, "get", () => active);
  for (const [text, mode] of fixtures) {
    active = { mode, inline: true };
    const instructions = await playbooks.default[dynamic]({
      messages: async () => [{ role: "user", content: text }],
    });
    const content = [specialist()?.content, instructions?.content].filter(Boolean).join("\n");
    assert.ok(content.length < 11_000, text);
    if (mode === "auto") assert.equal(content, "");
    else assert.match(content, /directly in this conversation/);
    assert.equal(content.includes("# Design work"), mode === "designer");
    assert.equal(content.includes("# Go-to-market work"), mode === "list-builder");
    t.diagnostic(`${mode}: ${content.length} characters of mode instructions and guides`);
  }
});

test("only current tool names trigger result-specific guidance", () => {
  const names = currentToolNames([
    { role: "tool", content: [{ type: "tool-result", toolName: "list_vercel_projects" }] },
    { role: "user", content: "Show it" },
    { role: "tool", content: [{ type: "tool-result", toolName: "get_gmail_thread", output: "deploy_vercel" }] },
  ]);
  assert.deepEqual(names, ["get_gmail_thread"]);
  const guide = playbooks.relevantGuides("Show it", names, "mail");
  assert.match(guide, /EmailMessage/);
  assert.doesNotMatch(guide, /VercelProject/);
  assert.match(playbooks.relevantGuides("Show it", ["list_vercel_projects"], "auto"), /VercelProject/);
  assert.match(playbooks.relevantGuides("Create a goal", [], "auto"), /GoalDefinition/);
  assert.match(playbooks.relevantGuides("Show it", ["repo_checkout"], "auto"), /# Code work/);
  assert.doesNotMatch(playbooks.relevantGuides("Show it", ["repo_checkout"], "coder"), /# Code work/);
});

test("shopping cues and search_shopping tool load ProductOffers guidance", () => {
  const fromTool = playbooks.relevantGuides(
    "show me options",
    ["search_shopping"],
    "auto",
  );
  assert.match(fromTool, /ProductOffers/);

  const fromText = playbooks.relevantGuides(
    "find black pants in stock and where i can buy them",
    [],
    "auto",
  );
  assert.match(fromText, /ProductOffers/);
});

test("encyclopedia and appearance turns load photo guidance, not unrelated turns", () => {
  for (const text of [
    "who's malcolm todd",
    "What is a pangolin?",
    "Tell me about Angkor Wat",
    "what does he look like",
    "show me her",
  ]) {
    const guide = playbooks.relevantGuides(text, [], "auto");
    assert.match(guide, /## Encyclopedia/);
    assert.match(guide, /imageSource/);
    assert.match(guide, /private people/);
  }
  assert.doesNotMatch(playbooks.relevantGuides("Help me write a note", [], "auto"), /## Encyclopedia/);
});

test("both chat paths teach progressive, sourced visual answers", () => {
  const illustrated = playbooks.relevantGuides("Show me her best films with posters", [], "auto");
  for (const prompt of [illustrated, QUICK_PATH_SYSTEM_PROMPT, chatJsonRenderPrompt()]) {
    assert.match(prompt, /PhotoStrip/);
    assert.match(prompt, /IllustratedRows/);
    assert.match(prompt, /\/props\/items\/-/);
    assert.match(prompt, /imageSource/);
    assert.match(prompt, /imageCredit/);
    assert.match(prompt, /HTTPS/);
  }
  assert.doesNotMatch(playbooks.relevantGuides("Help me write a note", [], "auto"), /PhotoStrip/);
});
