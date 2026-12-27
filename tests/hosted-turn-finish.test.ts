import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Client, SessionStore } from "eve/client";
import { latestEmptyReply } from "../lib/chat/empty-turn.ts";

const sources = [
  "agent/hooks/turn-budget.ts",
  "agent/lib/hosted-turn-finish.ts",
  "agent/lib/lane-state.ts",
  "agent/lib/turn-budget.ts",
  "agent/tools/no_reply.ts",
  "lib/chat/visible-tool-deliverable.ts",
  "lib/chat/inline-code-result.ts",
  "lib/chat/coder-receipt.ts",
  "lib/drive/tool-result.ts",
  "lib/watch/deploy.ts",
  "lib/pearl-lane.ts",
];

const mockAgent = `
import { defineAgent } from "eve";
import { mockModel } from "eve/evals";
let leaked = false;
const leakedCall = JSON.stringify({ name: "eve__tool", args: { input: { org_id: "org" }, name: "neon__list_projects" } });
export default defineAgent({
  experimental: { workflow: { modelCallsPerStep: 4 } },
  model: mockModel(({ lastUserMessage, tools, toolResults }) => {
    const request = lastUserMessage;
    const off = tools.length === 0;
    if (request === "simple") return "Direct answer.";
    if (request === "blank") return off ? "Recovered without tools." : "";
    if (request === "exhausted") return "";
    if (request === "quiet") return { toolCalls: [{ name: "no_reply", input: {} }] };
    if (request === "approval") return toolResults.length
      ? off ? "The approved action finished." : ""
      : { toolCalls: [{ name: "approved_action", input: {} }] };
    if (request === "blank-after-tools") return toolResults.length
      ? off ? "Recovered from " + JSON.stringify(toolResults.map((item) => item.output)) : ""
      : { toolCalls: [{ name: "web_search", input: { index: 42 } }] };
    if (request === "artifact") return toolResults.length
      ? ""
      : { toolCalls: [{ name: "write_file", input: {} }] };
    if (request === "broken-artifact") return toolResults.length
      ? off ? "The image could not be opened." : ""
      : { toolCalls: [{ name: "generate_image", input: {} }] };
    if (request === "batch" && !toolResults.length)
      return { toolCalls: Array.from({ length: 7 }, (_, index) => ({ name: "web_search", input: { index } })) };
    if (off && request === "leak-always") return leakedCall;
    if (off && request === "json") return JSON.stringify({ name: "Pearl", input: "notes" });
    if (off && request === "leak" && !leaked) {
      leaked = true;
      return leakedCall;
    }
    if (off) {
      return "Final answer without tools. Evidence: " + JSON.stringify(toolResults.map((item) => item.output));
    }
    return { toolCalls: [{ name: "web_search", input: { index: toolResults.length } }] };
  }),
});
`;

const quietChannel = `
import { defineChannel, POST } from "eve/channels";
export default defineChannel({
  routes: [
    POST("/fixture/quiet", async (_, { from }) => {
      const delivery = await from("quiet-fixture").send("quiet", { auth: null });
      return Response.json(delivery);
    }),
  ],
});
`;

const fixtures = {
  "package.json": '{"name":"pearl-finish-fixture","type":"module","dependencies":{"eve":"1.0.0-rc.16","ai":"7.0.166","zod":"^4"}}',
  "tsconfig.json": '{"compilerOptions":{"paths":{"@/*":["./*"]}}}',
  "agent/agent.ts": mockAgent,
  "agent/instructions.md": "Finish the request.",
  "agent/channels/eve.ts": `import { eveChannel } from "eve/channels/eve"; import { localDev } from "eve/channels/auth"; export default eveChannel({ auth: localDev() });`,
  "agent/channels/pearl-automation.ts": quietChannel,
  "agent/tools/web_search.ts": `
    import { defineTool } from "eve/tools";
    import { z } from "zod";
    export default defineTool({ description: "Retrieve one fixture result.", inputSchema: z.object({ index: z.number() }), execute: ({ index }) => ({ evidence: "FACT-" + index }) });
  `,
  "agent/tools/approved_action.ts": `
    import { defineTool } from "eve/tools";
    import { always } from "eve/tools/approval";
    import { z } from "zod";
    export default defineTool({ description: "Test a user-gated action.", inputSchema: z.object({}), approval: always(), execute: () => ({ applied: true }) });
  `,
  "agent/tools/write_file.ts": `
    import { defineTool } from "eve/tools";
    import { z } from "zod";
    export default defineTool({ description: "Return a standalone fixture file.", inputSchema: z.object({}), execute: () => ({ path: "fixture.md" }) });
  `,
  "agent/tools/generate_image.ts": `
    import { defineTool } from "eve/tools";
    import { z } from "zod";
    export default defineTool({ description: "Return a non-renderable fixture image.", inputSchema: z.object({}), execute: () => ({ url: "not-an-image-url" }) });
  `,
};

test("hosted eve turns enforce the tool-free finish and recover only once", {
  skip: process.env.PEARL_TEST_EVE_HTTP !== "1", timeout: 90_000,
}, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pearl-finish-"));
  const modules = resolve("node_modules");
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const address = socket.address();
  assert(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  await new Promise<void>((success, failure) => socket.close(err => err ? failure(err) : success()));
  await symlink(modules, join(dir, "node_modules"));
  await Promise.all([...sources, ...Object.keys(fixtures)].map(file => mkdir(join(dir, dirname(file)), { recursive: true })));
  await Promise.all([
    ...sources.map(file => copyFile(file, join(dir, file))),
    ...Object.entries(fixtures).map(([file, body]) => writeFile(join(dir, file), body)),
  ]);
  const child = spawn(process.execPath, [
    join(modules, "eve/bin/eve.js"), "dev", "--no-ui", "--no-default-extensions",
    "--host", "127.0.0.1", "--port", String(address.port),
  ], {
    cwd: dir,
    env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, CI: "1", NODE_ENV: "development" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exited = once(child, "exit");
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
    await rm(dir, { recursive: true, force: true });
  });
  let log = "";
  child.stdout.on("data", chunk => { log += String(chunk); });
  child.stderr.on("data", chunk => { log += String(chunk); });
  const signal = AbortSignal.any([t.signal, AbortSignal.timeout(75_000)]);
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && child.exitCode === null) {
    if ((await fetch(`${baseUrl}/eve/v1/health`, { signal }).catch(() => null))?.ok) break;
    await delay(100, undefined, { signal });
  }
  assert.ok(child.exitCode === null && Date.now() < deadline, log);
  const client = new Client({ baseUrl });
  const run = async (message: string) => {
    const { session, delivery } = await client.sessions.create({ message, signal });
    await delivery.result({ signal });
    const events = await Array.fromAsync(session.stream({ startIndex: 0, follow: false, signal }));
    const result = events.find(event => event.type === "turn.settled")?.data;
    assert.ok(result, JSON.stringify(events));
    return { result, events, session };
  };

  await t.test("ordinary replies use one model call", async () => {
    const { result, events } = await run("simple");
    assert.equal(result.outcome, "completed");
    assert.equal(events.filter(event => event.type === "model.started").length, 1);
  });
  await t.test("three searches finish in the original turn and survive reopening", async () => {
    const { result, events, session } = await run("loop");
    assert.equal(result.outcome, "completed", log);
    assert.equal(events.filter(event => event.type === "turn.started").length, 1);
    assert.equal(events.filter(event => event.type === "model.started").length, 4);
    assert.equal(events.filter(event => event.type === "call.started").length, 3);
    const reply = events.find(event => event.type === "content.completed" && event.data.phase === "reply" && event.data.kind === "text");
    assert.match(JSON.stringify(reply?.data), /Final answer without tools.*FACT-2/);
    assert.deepEqual(await Array.fromAsync(client.sessions.attach(session.id).stream({ follow: false, signal })), events);
  });
  await t.test("oversized parallel search preserves five results and declines the rest", async () => {
    const { result, events } = await run("batch");
    assert.equal(result.outcome, "completed", log);
    assert.equal(events.filter(event => event.type === "call.started").length, 5);
    assert.equal(events.filter(event => event.type === "call.settled" && event.data.outcome === "rejected").length, 2);
    assert.equal(events.filter(event => event.type === "model.started").length, 2);
    assert.match(JSON.stringify(events.find(event => event.type === "content.completed" && event.data.phase === "reply")), /FACT-4/);
  });
  await t.test("one blank retry succeeds, two blank attempts fail explicitly", async () => {
    const recovered = await run("blank");
    assert.equal(recovered.result.outcome, "completed", log);
    assert.equal(recovered.events.filter(event => event.type === "model.started").length, 2);
    assert.match(JSON.stringify(recovered.events.find(event => event.type === "content.completed" && event.data.phase === "reply")), /Recovered without tools/);
    const exhausted = await run("exhausted");
    assert.equal(exhausted.result.outcome, "failed");
    assert.equal(exhausted.events.filter(event => event.type === "model.started").length, 2);
    assert.equal(exhausted.events.find(event => event.type === "turn.settled")?.data.error?.code, "EMPTY_INTERACTIVE_REPLY");
    const reopened = new SessionStore({
      initialSession: { sessionId: exhausted.session.id, streamIndex: exhausted.session.state.streamIndex },
      initialEvents: exhausted.events,
    });
    assert.equal(reopened.snapshot.error?.name, "EMPTY_INTERACTIVE_REPLY");
    assert.equal(latestEmptyReply(reopened.snapshot.events), undefined);
    const legacy = exhausted.events.map((event) => event.type === "turn.settled"
      ? { ...event, data: { ...event.data, outcome: "completed" as const, error: undefined } }
      : event);
    assert.equal(latestEmptyReply(legacy), exhausted.result.turnId, JSON.stringify(legacy.filter(
      (event) => /^(delivery|turn|session)\./.test(event.type),
    )));
  });
  await t.test("a final answer written as a raw tool call is retried once", async () => {
    const recovered = await run("leak");
    assert.equal(recovered.result.outcome, "completed", log);
    assert.equal(recovered.events.filter(event => event.type === "model.started").length, 5);
    assert.equal(recovered.events.filter(event => event.type === "call.started").length, 3);
    const store = new SessionStore({
      initialSession: { sessionId: recovered.session.id, streamIndex: recovered.session.state.streamIndex },
      initialEvents: recovered.events,
    });
    const messages = JSON.stringify(store.snapshot.messages);
    assert.match(messages, /Final answer without tools.*FACT-2/);
    assert.doesNotMatch(messages, /neon__list_projects/);
    const json = await run("json");
    assert.equal(json.result.outcome, "completed", log);
    assert.equal(json.events.filter(event => event.type === "model.started").length, 4);
    assert.match(JSON.stringify(json.events.find(event => event.type === "content.completed" && event.data.phase === "reply")), /notes/);
    const exhausted = await run("leak-always");
    assert.equal(exhausted.result.outcome, "failed");
    assert.equal(exhausted.events.filter(event => event.type === "model.started").length, 5);
    assert.equal(exhausted.events.find(event => event.type === "turn.settled")?.data.error?.code, "EMPTY_INTERACTIVE_REPLY");
  });
  await t.test("blank after lookup retries with existing evidence and no extra calls", async () => {
    const { result, events } = await run("blank-after-tools");
    assert.equal(result.outcome, "completed", log);
    assert.equal(events.filter(event => event.type === "model.started").length, 3);
    assert.equal(events.filter(event => event.type === "call.started").length, 1);
    assert.match(JSON.stringify(events.find(event => event.type === "content.completed" && event.data.phase === "reply")), /Recovered from.*FACT-42/);
  });
  await t.test("a standalone file is not a blank failure or retried", async () => {
    const { result, events } = await run("artifact");
    assert.equal(result.outcome, "completed", log);
    assert.equal(events.filter(event => event.type === "call.started").length, 1);
    assert.equal(events.filter(event => event.type === "model.started").length, 2);
  });
  await t.test("an unusable deliverable does not suppress recovery", async () => {
    const { result, events } = await run("broken-artifact");
    assert.equal(result.outcome, "completed", log);
    assert.equal(events.filter(event => event.type === "model.started").length, 3);
    assert.equal(events.filter(event => event.type === "call.started").length, 1);
    assert.match(JSON.stringify(events.find(event => event.type === "content.completed" && event.data.phase === "reply")), /image could not be opened/);
  });
  await t.test("the automation channel can still intentionally finish quiet", async () => {
    const response = await fetch(`${baseUrl}/fixture/quiet`, { method: "POST", signal });
    assert.ok(response.ok, await response.clone().text());
    const { sessionId } = await response.json() as { sessionId: string };
    const events = [];
    for await (const event of client.sessions.attach(sessionId).stream({ signal })) {
      events.push(event);
      if (event.type === "turn.settled") break;
    }
    assert.ok(events.some(event => event.type === "call.requested" && event.data.capability.name === "no_reply"));
    const settled = events.find(event => event.type === "turn.settled");
    assert.equal(settled?.data.outcome, "completed");
    assert.deepEqual(settled?.data.reply ?? [], []);
  });
  await t.test("a parked approval doesn't start recovery; explicit cancellation stops it", async () => {
    const { session } = await client.sessions.create({ message: "approval", signal });
    let turnId: string | undefined;
    for await (const event of session.stream({ startIndex: 0, signal })) {
      if (event.type === "turn.paused") {
        turnId = event.data.turnId;
        break;
      }
    }
    assert.ok(turnId, log);
    await session.cancel({ turnId, signal });
    const events = [];
    for await (const event of session.stream({ startIndex: 0, signal })) {
      events.push(event);
      if (event.type === "turn.settled") break;
    }
    assert.equal(events.at(-1)?.type, "turn.settled");
    assert.equal(events.find(event => event.type === "turn.settled")?.data.outcome, "cancelled");
    assert.equal(events.filter(event => event.type === "call.started").length, 0);
    assert.equal(events.filter(event => event.type === "model.started").length, 1);
  });
  await t.test("approving a write executes it once even if the answer needs recovery", async () => {
    const { session } = await client.sessions.create({ message: "approval", signal });
    let answer: { interactionId: string; optionId: string } | undefined;
    for await (const event of session.stream({ startIndex: 0, signal })) {
      if (event.type === "interaction.opened" && event.data.request.kind === "approval") {
        const optionId = event.data.request.options?.[0]?.id;
        assert.ok(optionId);
        answer = { interactionId: event.data.interactionId, optionId };
        break;
      }
    }
    assert.ok(answer, log);
    await session.respond([answer]);
    const events = [];
    for await (const event of session.stream({ startIndex: 0, signal })) {
      events.push(event);
      if (event.type === "turn.settled") break;
    }
    assert.equal(events.find(event => event.type === "turn.settled")?.data.outcome, "completed", log);
    assert.equal(events.filter(event => event.type === "call.started").length, 1);
    assert.equal(events.filter(event => event.type === "model.started").length, 3);
    assert.match(JSON.stringify(events.find(event => event.type === "content.completed" && event.data.phase === "reply")), /The approved action finished/);
  });
});
