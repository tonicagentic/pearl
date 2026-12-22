import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createThinkingStateDweller,
  deriveLiveThinkingState,
  extractPartialArgString,
  extractReasoningHeading,
  THINKING_STATE_DWELL_MS,
} from "../lib/stream-thinking-state.ts";
import { chipForTool, statusLabelForTool } from "../lib/thread-activity.ts";

describe("extractReasoningHeading", () => {
  it("prefers the latest markdown heading", () => {
    assert.equal(
      extractReasoningHeading(
        "Warmup.\n\n**Gather sources**\nnotes\n\n**Draft outline**\nmore",
      ),
      "Draft outline",
    );
  });

  it("falls back to a short leading clause", () => {
    assert.equal(
      extractReasoningHeading(
        "Checking the calendar for conflicts before proposing times.",
      ),
      "Checking the calendar for conflicts before…",
    );
  });

  it("returns null for empty text", () => {
    assert.equal(extractReasoningHeading("   "), null);
  });
});

describe("statusLabelForTool / mail tools", () => {
  it("uses checking mail instead of tool ids", () => {
    assert.equal(
      statusLabelForTool(
        {
          type: "tool-call",
          toolName: "search_gmail_threads",
          args: { query: "is:unread" },
          status: { type: "running" },
        },
        { live: true },
      ),
      "Checking unread",
    );
  });
});

describe("extractPartialArgString / chipForTool streaming", () => {
  it("pulls string fields from partial JSON", () => {
    const argsText = '{"filePath":"/repo/notes.md","offset":';
    assert.equal(extractPartialArgString(argsText, "filePath"), "/repo/notes.md");
    assert.equal(
      chipForTool({
        type: "tool-call",
        toolName: "read_file",
        args: {},
        argsText,
        status: { type: "running" },
      }),
      "notes.md",
    );
  });

  it("prefers call.progress label in statusLabelForTool", () => {
    assert.equal(
      statusLabelForTool({
        type: "tool-call",
        toolName: "exa_agent_run",
        args: { query: "acme" },
        label: "Researching Acme funding",
        status: { type: "running" },
      }),
      "Researching Acme funding",
    );
  });
});

describe("deriveLiveThinkingState", () => {
  it("stays quiet before content by default (no Planning line)", () => {
    const state = deriveLiveThinkingState({
      statusType: "running",
      events: [{ type: "turn.started" }, { type: "model.started" }],
      parts: [],
    });
    assert.equal(state.phase, "pre-content");
    assert.equal(state.label, undefined);
  });

  it("honors a concrete waiting label before content", () => {
    const state = deriveLiveThinkingState({
      statusType: "running",
      waitingLabel: "Checking your mail",
      events: [{ type: "turn.started" }, { type: "model.started" }],
      parts: [],
    });
    assert.equal(state.phase, "pre-content");
    assert.equal(state.label, "Checking your mail");
  });

  it("quiets opaque Planning / Thinking waiting labels", () => {
    assert.equal(
      deriveLiveThinkingState({
        statusType: "running",
        waitingLabel: "Planning next moves",
        parts: [],
      }).label,
      undefined,
    );
    assert.equal(
      deriveLiveThinkingState({
        statusType: "running",
        waitingLabel: "Thinking",
        parts: [],
      }).label,
      undefined,
    );
  });

  it("surfaces reasoning headings", () => {
    const state = deriveLiveThinkingState({
      statusType: "running",
      parts: [
        {
          type: "reasoning",
          text: "**Check inbox**\nLooking…",
          status: { type: "running" },
        },
      ],
    });
    assert.equal(state.phase, "reasoning");
    assert.equal(state.label, "Check inbox");
  });

  it("stays quiet between settled tools", () => {
    const state = deriveLiveThinkingState({
      statusType: "running",
      parts: [
        {
          type: "tool-call",
          toolName: "web_search",
          args: { query: "done" },
          status: { type: "complete" },
        },
      ],
    });
    assert.equal(state.phase, "pre-content");
    assert.equal(state.label, undefined);
  });

  it("does not keep Thinking after reasoning settles", () => {
    const state = deriveLiveThinkingState({
      statusType: "running",
      parts: [
        {
          type: "reasoning",
          text: "**Done thinking**\n…",
          status: { type: "complete" },
        },
      ],
    });
    assert.equal(state.phase, "pre-content");
    assert.equal(state.label, undefined);
  });

  it("does not flash Planning next moves over trailing reply text", () => {
    const state = deriveLiveThinkingState({
      statusType: "running",
      parts: [
        {
          type: "tool-call",
          toolName: "web_search",
          args: { query: "done" },
          status: { type: "complete" },
        },
        {
          type: "text",
          text: "I'm your Brand Manager — I help with fashion branding.",
        },
      ],
    });
    assert.equal(state.label, undefined);
    assert.equal(state.phase, "idle");
  });

  it("surfaces streaming tool chips from argsText", () => {
    const state = deriveLiveThinkingState({
      statusType: "running",
      parts: [
        {
          type: "tool-call",
          toolName: "web_search",
          args: {},
          argsText: '{"query":"pearl agent"}',
          status: { type: "running" },
        },
      ],
    });
    assert.equal(state.phase, "tool");
    assert.match(state.label ?? "", /pearl agent/);
  });

  it("clears Planning next moves while a live todo card owns chrome", () => {
    const state = deriveLiveThinkingState({
      statusType: "running",
      parts: [
        {
          type: "tool-call",
          toolName: "todo",
          argsText:
            '{"todos":[{"content":"Add stepEnter mounts","status":"in_progress","priority":"high"}]}',
          status: { type: "running" },
        },
      ],
    });
    assert.equal(state.phase, "idle");
    assert.equal(state.label, undefined);
  });

  it("prefers call.progress labels from events", () => {
    const state = deriveLiveThinkingState({
      statusType: "running",
      events: [
        { type: "call.started", data: { callId: "c1" } },
        {
          type: "call.progress",
          data: { callId: "c1", label: "Browsing docs.exa.ai" },
        },
      ],
      parts: [
        {
          type: "tool-call",
          toolName: "browser",
          status: { type: "running" },
        },
      ],
    });
    assert.equal(state.label, "Browsing docs.exa.ai");
  });

  it("reports compaction and retry phases", () => {
    assert.equal(
      deriveLiveThinkingState({
        statusType: "running",
        events: [{ type: "context.started" }],
      }).label,
      "Catching up on earlier messages",
    );
    assert.equal(
      deriveLiveThinkingState({
        statusType: "running",
        events: [{ type: "model.retried" }],
      }).label,
      "Retrying model",
    );
  });

  it("yields when answer prose is active", () => {
    const state = deriveLiveThinkingState({
      statusType: "running",
      answerPhase: true,
      parts: [{ type: "text", text: "Here is the plan." }],
    });
    assert.equal(state.label, undefined);
  });

  it("quiets the status line while a subagent row owns the wait", () => {
    const fromEvents = deriveLiveThinkingState({
      statusType: "running",
      events: [
        { type: "task.started", data: { name: "coder", taskId: "t1" } },
        { type: "child.opened", data: { name: "coder" } },
      ],
      parts: [
        {
          type: "tool-call",
          toolName: "coder",
          status: { type: "complete" },
        },
      ],
    });
    assert.equal(fromEvents.phase, "subagent");
    assert.equal(fromEvents.label, undefined);

    const fromAgents = deriveLiveThinkingState({
      statusType: "running",
      agents: {
        child: {
          name: "coder",
          observation: {
            status: "following",
            conversation: {
              messages: [
                {
                  role: "assistant",
                  metadata: { status: "streaming" },
                  parts: [
                    {
                      type: "tool-call",
                      toolName: "bash",
                      args: { command: "pnpm tsc" },
                      status: { type: "running" },
                    },
                  ],
                },
              ],
            },
          },
        },
      },
    });
    assert.equal(fromAgents.phase, "subagent");
    assert.equal(fromAgents.label, undefined);
  });
});

describe("createThinkingStateDweller", () => {
  it("holds intermediate labels for the dwell window", () => {
    let t = 0;
    const dwell = createThinkingStateDweller({
      dwellMs: THINKING_STATE_DWELL_MS,
      now: () => t,
    });
    assert.equal(dwell.next("Thinking"), "Thinking");
    t += 100;
    assert.equal(dwell.next("Check inbox"), "Thinking");
    t += THINKING_STATE_DWELL_MS;
    assert.equal(dwell.flush(), "Check inbox");
  });

  it("skips transient labels when the stream outruns the hold", () => {
    let t = 0;
    const dwell = createThinkingStateDweller({
      dwellMs: THINKING_STATE_DWELL_MS,
      now: () => t,
    });
    assert.equal(dwell.next("A"), "A");
    t += 50;
    assert.equal(dwell.next("B"), "A");
    t += 50;
    assert.equal(dwell.next("C"), "A");
    assert.equal(dwell.peek(), "A");
    t += THINKING_STATE_DWELL_MS;
    assert.equal(dwell.flush(), "C");
  });

  it("clears immediately on undefined", () => {
    const dwell = createThinkingStateDweller({ now: () => 0 });
    dwell.next("Thinking");
    assert.equal(dwell.next(undefined), undefined);
  });

  it("reports exact nextFlushInMs for single-timeout scheduling", () => {
    let t = 1_000;
    const dwell = createThinkingStateDweller({ dwellMs: 900, now: () => t });
    assert.equal(dwell.next("Thinking"), "Thinking");
    assert.equal(dwell.nextFlushInMs(), null);
    t += 200;
    assert.equal(dwell.next("Searching notes"), "Thinking");
    assert.equal(dwell.nextFlushInMs(), 700);
    t += 700;
    assert.equal(dwell.flush(), "Searching notes");
    assert.equal(dwell.nextFlushInMs(), null);
  });
});

describe("transport phase & turn-bounded event scans", () => {
  it("never leaks Still connecting… after connected or between settled tools", () => {
    assert.equal(
      deriveLiveThinkingState({
        statusType: "running",
        waitingLabel: "Still connecting…",
        transportPhase: "connected",
        parts: [],
      }).label,
      undefined,
    );

    assert.equal(
      deriveLiveThinkingState({
        statusType: "running",
        waitingLabel: "Still connecting…",
        parts: [
          {
            type: "tool-call",
            toolName: "web_search",
            status: { type: "complete" },
          },
        ],
      }).label,
      undefined,
    );
  });

  it("shows Thinking pre-content when showPreContentFallback is enabled", () => {
    assert.equal(
      deriveLiveThinkingState({
        statusType: "running",
        showPreContentFallback: true,
        parts: [],
      }).label,
      "Thinking",
    );
  });

  it("ignores stale call.progress events from prior settled turns", () => {
    const state = deriveLiveThinkingState({
      statusType: "running",
      events: [
        { type: "call.progress", data: { callId: "old", label: "Old turn" } },
        { type: "turn.settled" },
        { type: "turn.started" },
      ],
      parts: [],
    });
    assert.equal(state.phase, "pre-content");
    assert.equal(state.label, undefined);
  });
});
