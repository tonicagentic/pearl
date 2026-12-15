// Derive the background-run list from the eve subagent event stream
// (consumed by the background inbox UI). Pure and deterministic given `now`
// so the failure states are testable.
//
// Event lifecycle:
// Legacy (still observed in older chat_event rows):
// - `subagent.called` — the delegation; carries name, callId, childSessionId.
// - `subagent.completed` WITH `backgroundTask` — the tool call returning its
//   "working" receipt; the run is admitted but not done.
// - `subagent.completed` WITHOUT `backgroundTask` (with `output`) — the child
//   finished; `output` is the child's structured result.
//
// v27:
// - `task.started` — background task admitted (`startedBy.callId`, `taskId`, `name`).
// - `child.opened` — child session attached (`owner.callId|taskId`, `name`).
// - `call.started` — a call (possibly a follow-up) reaches a resumable task.
// - `call.settled` — a call delivered a result, failed or was interrupted.
// - `task.ended` — close outstanding calls, without erasing earlier replies.
//
// Failure state: eve dev cancels live tasks when the parent session finalizes
// (e.g. a dev-server restart), which leaves a receipt with no completion in
// the log. A run with no completion after STALE_REVIEW_S is reported as
// "failed" so it does not show as running forever; a late completion event
// still flips it back to ready.

export type SubagentRunState = "running" | "ready" | "failed" | "cancelled";

export function isWorkingReceipt(output: unknown): boolean {
  if (!output || typeof output !== "object") return false;
  const receipt = output as { status?: string; backgroundTask?: { status?: string } };
  return receipt.status === "working" || receipt.backgroundTask?.status === "working";
}

function settledStateFromResult(result: unknown): SubagentRunState {
  const outcome =
    result &&
    typeof result === "object" &&
    "outcome" in result &&
    typeof (result as { outcome?: unknown }).outcome === "string"
      ? (result as { outcome: string }).outcome
      : undefined;
  if (
    outcome === "cancelled" ||
    outcome === "canceled" ||
    outcome === "interrupted" ||
    outcome === "aborted" ||
    outcome === "abandoned"
  ) {
    return "cancelled";
  }
  if (outcome === "failed" || outcome === "error" || outcome === "rejected") {
    return "failed";
  }
  return "ready";
}

export type SubagentRun = {
  readonly callId: string;
  readonly name: string;
  readonly at: number;
  readonly settledAt?: number;
  readonly state: SubagentRunState;
  /** False while the child run has not delivered its final output. */
  readonly delivered: boolean;
  readonly result?: unknown;
};

export const SLOW_REVIEW_S = 180;
export const STALE_REVIEW_S = 1800;

type StreamEvent = {
  readonly type?: string;
  readonly meta?: { readonly at?: string };
  readonly data?: {
    readonly subagentName?: string;
    readonly name?: string;
    readonly callId?: string;
    readonly taskId?: string;
    readonly output?: unknown;
    readonly outputOf?: { readonly callId: string };
    readonly outcome?: string;
    readonly backgroundTask?: { readonly status?: string; readonly taskId?: string };
    readonly startedBy?: { readonly callId?: string };
    readonly owner?: { readonly callId?: string; readonly taskId?: string };
  };
};

type MutableRun = {
  callId?: string;
  taskId?: string;
  name: string;
  at: number;
  delivered: boolean;
  settledAt?: number;
  result?: unknown;
};

function eventTime(event: StreamEvent): number {
  const at = event.meta?.at ? Date.parse(event.meta.at) : NaN;
  return Number.isFinite(at) ? at : 0;
}

export function deriveSubagentRuns(
  events: readonly unknown[],
  now: number,
): SubagentRun[] {
  const list: MutableRun[] = [];
  const calls = new Map<string, MutableRun>();
  const tasks = new Map<string, MutableRun[]>();

  function start(event: StreamEvent, callId?: string, taskId?: string) {
    const first = taskId ? tasks.get(taskId)?.[0] : undefined;
    const existing = callId ? calls.get(callId) : first;
    // A task-owned child can appear before its call. Bind that placeholder
    // once, but keep subsequent calls to a resumable task distinct.
    let run = existing ?? (first?.callId ? undefined : first);
    const name = event.data?.name ?? event.data?.subagentName;
    if (!run) {
      run = { name: name ?? first?.name ?? "subagent", at: eventTime(event), delivered: false };
      list.push(run);
    }
    if (name) run.name = name;
    if (!run.at) run.at = eventTime(event);
    if (callId) {
      run.callId = callId;
      calls.set(callId, run);
    }
    if (taskId && !run.taskId) {
      run.taskId = taskId;
      const group = tasks.get(taskId) ?? [];
      group.push(run);
      tasks.set(taskId, group);
    }
  }

  function settle(run: MutableRun, event: StreamEvent, result: unknown) {
    run.delivered = true;
    run.settledAt = eventTime(event) || undefined;
    run.result = result;
  }

  for (const raw of events) {
    const event = raw as StreamEvent;
    const data = event?.data;
    if (!data) continue;
    const { callId, taskId, output, outcome } = data;
    if (event.type === "subagent.called" ||
        (event.type === "subagent.completed" &&
          (isWorkingReceipt(data) || isWorkingReceipt(output)))) {
      start(event, callId, data.backgroundTask?.taskId ?? taskId);
      continue;
    }

    if (event.type === "task.started") {
      start(event, data.startedBy?.callId ?? callId, taskId);
      continue;
    }

    if (event.type === "call.started" && callId && taskId && tasks.has(taskId)) {
      start(event, callId, taskId);
      continue;
    }

    if (event.type === "child.opened") {
      start(event, data.owner?.callId, data.owner?.taskId ?? taskId);
      continue;
    }

    if (event.type === "subagent.completed" || event.type === "task.ended") {
      const name = data.name ?? data.subagentName;
      // Only ID-less legacy rows may match by name, and only unambiguously.
      const candidates = callId ? [calls.get(callId)] : taskId
        ? tasks.get(taskId) ?? []
        : list.filter((run) => !run.delivered && run.name === name);
      if (!callId && !taskId && candidates.length !== 1) continue;
      for (const run of candidates) {
        if (!run || run.delivered) continue;
        settle(run, event, event.type === "subagent.completed" ? output : data);
      }
      continue;
    }

    if (event.type === "call.settled" && callId) {
      const run = calls.get(callId);
      if (!run) continue;
      if (outcome && outcome !== "completed") {
        settle(run, event, data);
      } else if (!isWorkingReceipt(output) && !isWorkingReceipt(data) &&
          (output !== undefined || outcome === "completed")) {
        const shared = data.outputOf && calls.get(data.outputOf.callId)?.result;
        settle(run, event, output ?? shared ?? data);
      }
    }
  }

  return list.map((run, index) => {
    const stale = !run.delivered && run.at > 0 && now - run.at >= STALE_REVIEW_S * 1000;
    return {
      callId: run.callId ?? `run-${run.taskId ?? index}`,
      name: run.name,
      at: run.at,
      settledAt: run.settledAt,
      delivered: run.delivered,
      result: run.result,
      state: run.delivered
        ? settledStateFromResult(run.result)
        : stale
          ? ("failed" as const)
          : ("running" as const),
    };
  });
}
