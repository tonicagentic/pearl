import assert from "node:assert/strict";
import { test } from "node:test";
import {
  deriveSubagentRuns,
  STALE_REVIEW_S,
} from "../lib/agent/subagent-runs.ts";
import {
  formatElapsed,
  stabilizeSubagentRuns,
} from "../lib/chat/task-elapsed.ts";

// Real event shapes (from chat_event rows):
const CALLED = {
  type: "subagent.called",
  meta: { at: "2026-09-20T19:59:57.551Z" },
  data: {
    name: "editor",
    callId: "chatcmpl-tool-editor",
    toolName: "editor",
    childSessionId: "wrun_child",
  },
};

const RECEIPT = {
  // The tool call returning its working receipt (background task admitted).
  type: "subagent.completed",
  meta: { at: "2026-09-20T19:28:09.609Z" },
  data: {
    subagentName: "editor",
    callId: "chatcmpl-tool-editor",
    output: { agentId: "ag_editor:x", status: "working", taskId: "task_x" },
    backgroundTask: { status: "working", taskId: "task_x" },
  },
};

const FINAL_COMPLETION = {
  // The child finishing with its structured review.
  type: "subagent.completed",
  meta: { at: "2026-09-20T20:01:00.000Z" },
  data: {
    name: "editor",
    output: {
      overall: "solid",
      coherence: { score: 8, issues: [] },
      flow: { score: 7, issues: [] },
      audienceFit: { score: 9, audience: "engineers", issues: [] },
    },
  },
};

const AT = Date.parse(CALLED.meta.at);

test("a delegation call produces a running run", () => {
  const runs = deriveSubagentRuns([CALLED], AT + 5_000);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].state, "running");
  assert.equal(runs[0].name, "editor");
});

test("the working receipt also starts a run, deduped by callId", () => {
  const called10sLater = {
    ...CALLED,
    meta: { at: "2026-09-20T19:28:19.609Z" },
  };
  const runs = deriveSubagentRuns(
    [RECEIPT, called10sLater],
    Date.parse(called10sLater.meta.at) + 5_000,
  );
  assert.equal(runs.length, 1, "called and receipt are the same delegation");
  assert.equal(runs[0].state, "running");
});

test("final completion flips the run to ready with the review scores", () => {
  const runs = deriveSubagentRuns(
    [CALLED, FINAL_COMPLETION],
    Date.parse(FINAL_COMPLETION.meta.at) + 1_000,
  );
  assert.equal(runs[0].state, "ready");
  const review = runs[0].result as { coherence: { score: number } };
  assert.equal(review.coherence.score, 8);
});

test("a run with no completion past the stale bound is failed", () => {
  const now = AT + (STALE_REVIEW_S + 60) * 1000;
  const runs = deriveSubagentRuns([CALLED], now);
  assert.equal(runs[0].state, "failed");
});

test("an interrupted receipt (no child started) also goes failed when stale", () => {
  const now = Date.parse(RECEIPT.meta.at) + (STALE_REVIEW_S + 60) * 1000;
  const runs = deriveSubagentRuns([RECEIPT], now);
  assert.equal(runs[0].state, "failed");
});

test("a late completion recovers a stale run back to ready", () => {
  const lateCompletion = {
    ...FINAL_COMPLETION,
    meta: { at: "2026-09-20T20:35:00.000Z" },
  };
  const runs = deriveSubagentRuns(
    [CALLED, lateCompletion],
    Date.parse(lateCompletion.meta.at) + 1_000,
  );
  assert.equal(runs[0].state, "ready");
  assert.equal((runs[0].result as { overall: string }).overall, "solid");
});

test("a fresh run is not marked failed before the stale bound", () => {
  const now = AT + (STALE_REVIEW_S - 60) * 1000;
  const runs = deriveSubagentRuns([CALLED], now);
  assert.equal(runs[0].state, "running");
});

test("pre-stale now ticks keep the same lifecycle fields", () => {
  const early = deriveSubagentRuns([CALLED], AT + 5_000);
  const later = deriveSubagentRuns(
    [CALLED],
    AT + (STALE_REVIEW_S - 60) * 1000,
  );
  assert.equal(early[0].state, later[0].state);
  assert.equal(early[0].delivered, later[0].delivered);
  assert.equal(early[0].callId, later[0].callId);
  const held = stabilizeSubagentRuns(early, later);
  assert.equal(held[0], early[0], "stabilize reuses the prior run object");
});

test("formatElapsed matches assistant-ui task-card buckets", () => {
  assert.equal(formatElapsed(400), "<1s");
  assert.equal(formatElapsed(4200), "4.2s");
  assert.equal(formatElapsed(12_000), "12s");
  assert.equal(formatElapsed(72_000), "1m 12s");
});

test("runs without a matching name are not completed by another subagent", () => {
  const otherDone = {
    ...FINAL_COMPLETION,
    data: { name: "other", output: { overall: "x" } },
  };
  const runs = deriveSubagentRuns([CALLED, otherDone], AT + 5_000);
  assert.equal(runs[0].state, "running");
});

test("v27 task.started + child.opened start a running run", () => {
  const started = {
    type: "task.started",
    meta: { at: "2026-09-20T19:59:57.551Z" },
    data: {
      kind: "background",
      name: "editor",
      taskId: "task_x",
      startedBy: { callId: "call_editor" },
    },
  };
  const opened = {
    type: "child.opened",
    meta: { at: "2026-09-20T19:59:58.000Z" },
    data: {
      name: "editor",
      sessionId: "sess_child",
      stream: "https://example.test/stream",
      owner: { taskId: "task_x" },
    },
  };
  const runs = deriveSubagentRuns([started, opened], AT + 5_000);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].state, "running");
  assert.equal(runs[0].callId, "call_editor");
  assert.equal(runs[0].name, "editor");
});

test("v27 task.ended settles the run", () => {
  const started = {
    type: "task.started",
    meta: { at: "2026-09-20T19:59:57.551Z" },
    data: {
      kind: "background",
      name: "editor",
      taskId: "task_x",
      startedBy: { callId: "call_editor" },
    },
  };
  const ended = {
    type: "task.ended",
    meta: { at: "2026-09-20T20:01:00.000Z" },
    data: { taskId: "task_x", outcome: "completed" },
  };
  const runs = deriveSubagentRuns(
    [started, ended],
    Date.parse(ended.meta.at) + 1_000,
  );
  assert.equal(runs[0].state, "ready");
  assert.equal((runs[0].result as { outcome: string }).outcome, "completed");
});

test("v27 task.ended with cancelled outcome marks the run cancelled", () => {
  const started = {
    type: "task.started",
    meta: { at: "2026-09-20T19:59:57.551Z" },
    data: {
      kind: "background",
      name: "coder",
      taskId: "task_c",
      startedBy: { callId: "call_coder" },
    },
  };
  const ended = {
    type: "task.ended",
    meta: { at: "2026-09-20T20:01:00.000Z" },
    data: { taskId: "task_c", outcome: "cancelled" },
  };
  const runs = deriveSubagentRuns(
    [started, ended],
    Date.parse(ended.meta.at) + 1_000,
  );
  assert.equal(runs[0].state, "cancelled");
});

const started = (callId: string) => ({
  type: "task.started",
  meta: CALLED.meta,
  data: { name: "editor", taskId: `task-${callId}`, startedBy: { callId } },
});

test("unmatched IDs and ambiguous legacy names never complete a parallel sibling", () => {
  const runs = deriveSubagentRuns([
    started("a"), started("b"),
    { type: "task.ended", data: { name: "editor", taskId: "other", outcome: "failed" } },
    FINAL_COMPLETION,
  ], AT + 5000);
  assert.deepEqual(runs.map((run) => run.state), ["running", "running"]);
});

test("working receipts are not terminal, including legacy output-only receipts", () => {
  for (const type of ["subagent.completed", "call.settled"]) {
    const [run] = deriveSubagentRuns([started("a"), {
      type, data: { callId: "a", outcome: "completed", output: { status: "working" } },
    }], AT + 5000);
    assert.equal(run.state, "running");
  }
});

test("call outcomes without output settle, and task teardown preserves the call result and time", () => {
  for (const [outcome, expected] of [["failed", "failed"], ["rejected", "failed"], ["interrupted", "cancelled"]]) {
    const [run] = deriveSubagentRuns([started("a"), {
      type: "call.settled", data: { callId: "a", outcome },
    }], AT + 5000);
    assert.equal(run.state, expected);
  }
  const output = { handoff: { summary: "All done" } };
  const [run] = deriveSubagentRuns([
    started("a"),
    { type: "call.settled", meta: FINAL_COMPLETION.meta, data: { callId: "a", outcome: "completed", output } },
    { type: "task.ended", data: { taskId: "task-a", outcome: "completed" } },
  ], AT + 120000);
  assert.equal(run.result, output);
  assert.equal(run.settledAt, Date.parse(FINAL_COMPLETION.meta.at));
});

test("child-first replay and a repeated call to the same task retain separate lifecycles", () => {
  const runs = deriveSubagentRuns([
    { type: "child.opened", meta: CALLED.meta, data: { name: "editor", owner: { taskId: "task-a" } } },
    started("a"),
    { type: "call.started", meta: CALLED.meta, data: { callId: "a", taskId: "task-a" } },
    { type: "call.settled", data: { callId: "a", outcome: "completed", output: "done" } },
    { type: "call.started", meta: CALLED.meta, data: { callId: "b", taskId: "task-a" } },
    { type: "task.ended", data: { taskId: "task-a", outcome: "cancelled" } },
  ], AT + 5000);
  assert.deepEqual(runs.map((run) => [run.callId, run.state]), [["a", "ready"], ["b", "cancelled"]]);
});
