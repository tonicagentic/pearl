import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { APICallError, simulateReadableStream, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import type { RunQuickPathTurnInput } from "../lib/chat/quick-path-runner.ts";

type MockStream = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>;
type Part = MockStream["stream"] extends ReadableStream<infer T> ? T : never;
type FinishReason = Extract<Part, { type: "finish" }>["finishReason"]["unified"];

const userMessage = "Create a goal on my Goals list.";
const messages = [{ role: "user", content: userMessage }] as const;
const modelId = "openai/gpt-6.2-sol";
const longResult = `${"x".repeat(900)} full result`;

function finish(
  unified: FinishReason = "stop",
  input = 10,
  output = 5,
): Part {
  return {
    type: "finish",
    finishReason: { unified, raw: undefined },
    usage: {
      inputTokens: { total: input, noCache: input - 3, cacheRead: 2, cacheWrite: 1 },
      outputTokens: { total: output, text: output - 1, reasoning: 1 },
    },
  };
}

function textParts(...deltas: string[]): Part[] {
  return [
    { type: "text-start", id: "text" },
    ...deltas.map((delta) => ({ type: "text-delta" as const, id: "text", delta })),
    { type: "text-end", id: "text" },
  ];
}

function callTool(toolName = "create_goal", toolCallId = "call-1"): Part {
  return { type: "tool-call", toolCallId, toolName, input: "{}" };
}

const toolStep = [callTool(), finish("tool-calls")];

test("legacy quick runner's empty-after-tools recovery", async (t) => {
  // Keep the real SDK's stream, tool executor, response messages, and usage
  // machinery. Swap only the runner's gateway model constructor.
  const runnerUrl = new URL("../lib/chat/quick-path-runner.ts", import.meta.url).href;
  const shim = `data:text/javascript,${encodeURIComponent(`
    export * from ${JSON.stringify(import.meta.resolve("ai"))};
    let model;
    export const setModel = value => { model = value; };
    export const gateway = () => model;
  `)}`;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      return specifier === "ai" && context.parentURL === runnerUrl
        ? { shortCircuit: true, url: shim }
        : next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const { setModel } = await import(shim);
  const { runQuickPathTurn } = await import("../lib/chat/quick-path-runner.ts");

  function fixture(...steps: (Part[] | (() => MockStream))[]) {
    const effects: string[] = [];
    let calls = 0;
    const model = new MockLanguageModelV4({
      modelId,
      doStream: async () => {
        const scripted = steps[calls++];
        assert.ok(scripted, `unexpected model call ${calls}`);
        return typeof scripted === "function"
          ? scripted()
          : {
              stream: simulateReadableStream({
                chunks: scripted,
                initialDelayInMs: null,
                chunkDelayInMs: null,
              }),
            };
      },
    });
    setModel(model);
    const tools = {
      create_goal: tool({
        inputSchema: z.object({}),
        execute: async () => {
          effects.push("create_goal");
          return { status: "ok", text: longResult };
        },
      }),
      list_goals: tool({
        inputSchema: z.object({}),
        execute: async () => ({ status: "not_connected", provider: "calendar" }),
      }),
      list_projects: tool({ inputSchema: z.object({}) }),
      escalate: tool({
        inputSchema: z.object({}),
        execute: async () => ({ status: "escalate" }),
      }),
    };
    return {
      model,
      effects,
      run: (overrides: Partial<RunQuickPathTurnInput> = {}) =>
        runQuickPathTurn({
          messages,
          latestUserMessage: userMessage,
          tools,
          modelIdOverride: modelId,
          resolveUsage: true,
          ...overrides,
        }),
    };
  }

  await t.test("uses results from every step, streams live, and accounts for both calls", { timeout: 5000 }, async () => {
    const firstDelta = Promise.withResolvers<string>();
    let recoverStream!: ReadableStreamDefaultController<Part>;
    const { model, effects, run } = fixture(
      toolStep,
      [callTool("list_goals", "call-2"), finish("tool-calls", 15, 6)],
      [finish("stop", 20, 7)],
      () => ({
        stream: new ReadableStream({
          start(controller) {
            recoverStream = controller;
            controller.enqueue({ type: "text-start", id: "answer" });
            controller.enqueue({ type: "text-delta", id: "answer", delta: "Goal " });
          },
        }),
      }),
    );
    const events: string[] = [];
    const deltas: string[] = [];
    const turn = run({
      callbacks: {
        onToolStart: (name) => events.push(`start:${name}`),
        onToolEnd: (name) => events.push(`end:${name}`),
        onConnectionRequired: (prompt) => events.push(`connect:${prompt.provider}`),
        onTextDelta: (delta) => {
          deltas.push(delta);
          firstDelta.resolve(delta);
        },
      },
    });

    assert.equal(await firstDelta.promise, "Goal ");
    recoverStream.enqueue({ type: "text-delta", id: "answer", delta: "created." });
    recoverStream.enqueue({ type: "text-end", id: "answer" });
    recoverStream.enqueue(finish("stop", 25, 8));
    recoverStream.close();

    const result = await turn;
    assert.equal(model.doStreamCalls.length, 4);
    const [original, , lastOriginal, recovery] = model.doStreamCalls;
    assert.ok(original.tools?.length);
    assert.equal(recovery.tools?.length ?? 0, 0);
    assert.deepEqual(recovery.providerOptions, original.providerOptions);
    assert.equal(recovery.maxOutputTokens, original.maxOutputTokens);
    assert.match(JSON.stringify(recovery.prompt[0]), /visible answer/);
    assert.deepEqual(recovery.prompt.slice(1), lastOriginal.prompt.slice(1));
    const toolResults = recovery.prompt.flatMap((message) =>
      message.role === "tool" ? message.content : []
    );
    assert.deepEqual(toolResults.map((part) => part.type === "tool-result" && part.toolCallId), ["call-1", "call-2"]);
    assert.match(JSON.stringify(toolResults), /full result/);
    assert.deepEqual(effects, ["create_goal"]);
    assert.deepEqual(events, [
      "start:create_goal", "end:create_goal", "start:list_goals", "connect:calendar", "end:list_goals",
    ]);
    assert.deepEqual(deltas, ["Goal ", "created."]);
    assert.equal(result.outcome, "answered");
    assert.equal(result.reply, "Goal created.");
    assert.equal(result.preToolText, "");
    assert.equal(result.stepsCount, 4);
    assert.equal(result.toolRounds, 2);
    assert.deepEqual(result.toolCalls.map((call) => call.status), ["completed", "completed"]);
    assert.doesNotMatch(JSON.stringify(result.toolCalls), /full result/);
    assert.equal(result.timing.ttftFirstSignalMs, result.timing.ttftToolMs);
    assert.ok(result.timing.ttftTextMs! >= result.timing.ttftToolMs!);
    assert.equal(result.usage?.inputTokens, 70);
    assert.equal(result.usage?.outputTokens, 26);
    assert.equal(result.usage?.cacheReadTokens, 8);
    assert.equal(result.usage?.cacheWriteTokens, 4);
    assert.equal((await result.rawUsagePromise as { totalTokens: number }).totalTokens, 96);
  });

  await t.test("does not recover a visible reply, including pre-tool text", async () => {
    for (const [first, second] of [
      [[...textParts("Checking this."), ...toolStep], [finish()]],
      [toolStep, [...textParts("Goal created."), finish()]],
    ] as const) {
      const { model, run } = fixture([...first], [...second]);
      assert.equal((await run()).outcome, "answered");
      assert.equal(model.doStreamCalls.length, 2);
    }
  });

  await t.test("does not recover a blank stream without settled tools", async () => {
    for (const step of [
      [finish()],
      [callTool("list_projects"), finish("tool-calls")],
    ]) {
      const { model, run } = fixture(step);
      assert.equal((await run()).outcome, "error");
      assert.equal(model.doStreamCalls.length, 1);
    }
  });

  await t.test("keeps escalation, provider errors, and filtered finishes out of recovery", async () => {
    {
      const { model, run } = fixture([callTool("escalate"), finish("tool-calls")]);
      let escalations = 0;
      const result = await run({ callbacks: { onEscalate: () => { escalations++; } } });
      assert.equal(result.outcome, "escalate");
      assert.equal(escalations, 1);
      assert.equal(model.doStreamCalls.length, 1);
    }
    for (const tail of [
      [{ type: "error", error: new Error("provider failed") } satisfies Part],
      [finish("content-filter")],
    ]) {
      const { model, run } = fixture(toolStep, tail);
      assert.equal((await run()).outcome, "error");
      assert.equal(model.doStreamCalls.length, 2);
    }
  });

  await t.test("does not recover after user cancellation or repetition", async () => {
    {
      const abort = new AbortController();
      const { model, effects, run } = fixture(toolStep, () => {
        abort.abort();
        return { stream: simulateReadableStream({ chunks: [finish()], chunkDelayInMs: null }) };
      });
      const result = await run({ abortSignal: abort.signal });
      assert.equal(result.outcome, "aborted");
      assert.deepEqual(effects, ["create_goal"]);
      assert.equal(model.doStreamCalls.length, 2);
    }
    {
      const repeated = "This is the same sentence. ".repeat(3);
      const { model, run } = fixture(toolStep, [...textParts(repeated), finish()]);
      const result = await run();
      assert.equal(result.outcome, "error");
      assert.equal(result.repetitionTripped, true);
      assert.equal(model.doStreamCalls.length, 2);
    }
  });

  await t.test("cancels the recovery stream using the caller's signal", async () => {
    const abort = new AbortController();
    const { model, effects, run } = fixture(toolStep, [finish()], () => ({
      stream: new ReadableStream({
        start(controller) {
          for (const part of textParts("Goal")) controller.enqueue(part);
        },
      }),
    }));
    const result = await run({
      abortSignal: abort.signal,
      callbacks: { onTextDelta: () => abort.abort() },
    });
    assert.equal(result.outcome, "aborted");
    assert.equal(result.reply, "Goal");
    assert.equal(result.usage?.inputTokens, 20);
    assert.deepEqual(effects, ["create_goal"]);
    assert.equal(model.doStreamCalls[2].abortSignal?.aborted, true);
    assert.equal(model.doStreamCalls.length, 3);
  });

  await t.test("stops after one blank recovery and keeps usage available", async () => {
    const { model, effects, run } = fixture(
      toolStep,
      [...textParts(" \n"), finish()],
      [...textParts(" "), finish("stop", 20, 7)],
    );
    const result = await run({ resolveUsage: false });
    assert.equal(result.outcome, "error");
    assert.equal(result.errorMessage, "Pearl finished without a reply. Any completed actions were kept.");
    assert.equal(result.usage, null);
    assert.equal((await result.rawUsagePromise as { inputTokens: number }).inputTokens, 40);
    assert.deepEqual(effects, ["create_goal"]);
    assert.equal(model.doStreamCalls.length, 3);
  });

  await t.test("ignores tool calls the provider attempts during recovery", async () => {
    const { model, effects, run } = fixture(toolStep, [finish()], toolStep);
    const toolStarts: string[] = [];
    const result = await run({ callbacks: { onToolStart: (name) => toolStarts.push(name) } });
    assert.equal(result.outcome, "error");
    assert.deepEqual(effects, ["create_goal"]);
    assert.deepEqual(toolStarts, ["create_goal"]);
    assert.equal(result.toolCalls.length, 1);
    assert.equal(model.doStreamCalls.length, 3);
  });

  await t.test("does not retry transient recovery errors and preserves primary usage", async () => {
    const { model, effects, run } = fixture(toolStep, [finish()], () => {
      throw new APICallError({
        message: "recovery failed",
        url: "https://test.invalid/",
        requestBodyValues: {},
        statusCode: 503,
      });
    });
    const result = await run();
    assert.equal(result.outcome, "error");
    assert.match(result.errorMessage ?? "", /recovery failed/);
    assert.equal(result.usage?.inputTokens, 20);
    assert.deepEqual(effects, ["create_goal"]);
    assert.equal(model.doStreamCalls.length, 3);
  });

  await t.test("bounds a stalled recovery without waiting on the wall clock", { timeout: 5000 }, async (t) => {
    const timer = new AbortController();
    const recoveryStarted = Promise.withResolvers<void>();
    const timeout = t.mock.method(AbortSignal, "timeout", () => timer.signal);
    const { model, run } = fixture(toolStep, [finish()], () => {
      recoveryStarted.resolve();
      return { stream: new ReadableStream() };
    });
    const turn = run();
    await recoveryStarted.promise;
    timer.abort(new DOMException("Recovery timed out", "TimeoutError"));
    const result = await turn;

    assert.deepEqual(timeout.mock.calls.map((call) => call.arguments), [[10_000]]);
    assert.equal(result.outcome, "error");
    assert.match(result.errorMessage ?? "", /timed out/);
    assert.equal(result.usage?.inputTokens, 20);
    assert.equal(model.doStreamCalls.length, 3);
  });
});
