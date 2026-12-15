// Opt-in Metro stream diagnostics. Set EXPO_PUBLIC_STREAM_TRACE=1 in
// mobile/.env.local (dev only) to log timing and lengths — never message text,
// attachment names, credentials, or event payloads.
// Per-writer timing keeps a background Job out of the visible chat's samples.

import {
  createStreamTurnTrace,
  firstDeltaMs,
  firstPaintMs,
  type StreamTurnTrace,
} from "./stream-contract";

export type StreamTraceStage =
  | "send"
  | "delta"
  | "source"
  | "paint"
  | "settled";

let turn: StreamTurnTrace | null = null;
let seq = 0;

function enabled(): boolean {
  return __DEV__ && process.env.EXPO_PUBLIC_STREAM_TRACE === "1";
}

function now(): number {
  return performance.now();
}

// Durable turns are concurrent. Keep counters local to the store and retain
// only offsets/timestamps, never text. The playground opts in independently.
function newLiveTrace() {
  return {
    id: ++seq,
    started: now(),
    firstCommitMs: null as number | null,
    stages: {} as Partial<Record<"prepared" | "accepted" | "model" | "tool" | "feedback" | "word", number>>,
    arrivals: [] as number[],
    pending: new Map<string, { end: number; at: number }[]>(),
    lengths: new Map<string, number>(),
    delays: [] as number[],
    commits: 0, publishes: 0, boundaries: 0, requests: 0, combined: 0,
    settled: false,
  };
}
const live = new WeakMap<object, ReturnType<typeof newLiveTrace>>();

export function beginLiveTrace(store: object, replay = false) {
  if (__DEV__ && (replay || enabled())) live.set(store, newLiveTrace());
}

export function traceLiveStage(store: object, stage: keyof ReturnType<typeof newLiveTrace>["stages"]) {
  const turn = live.get(store);
  if (!turn || turn.settled || turn.stages[stage] !== undefined) return;
  turn.stages[stage] = Math.round(now() - turn.started);
  if (stage === "feedback" || stage === "word") {
    requestAnimationFrame(() => {
      if (live.get(store) !== turn) return;
      log("paint", { id: turn.id, stage, ms: Math.round(now() - turn.started) });
    });
  }
}

export function traceLiveDelta(store: object, part: string, chars: number) {
  const turn = live.get(store);
  if (!turn || turn.settled || !chars) return;
  const at = now();
  const end = (turn.lengths.get(part) ?? 0) + chars;
  turn.lengths.set(part, end);
  turn.arrivals.push(at);
  const pending = turn.pending.get(part) ?? [];
  pending.push({ end, at });
  turn.pending.set(part, pending);
}

export function traceLiveTick(store: object, kind: "publishes" | "boundaries") {
  const turn = live.get(store);
  if (turn && !turn.settled) turn[kind]++;
}

export function traceLiveSync(store: object, events: number, cursor: boolean) {
  const turn = live.get(store);
  if (!turn) return;
  turn.requests++;
  if (events && cursor) turn.combined++;
  // The ordered persistence queue can drain after the UI settles.
  if (turn.settled) log("settled", { id: turn.id, requests: turn.requests, combined: turn.combined });
}

export function traceLiveCommit(store: object, part: string | undefined, length: number) {
  const turn = live.get(store);
  if (!turn || turn.settled) return;
  const key = part ?? (turn.pending.size === 1 ? turn.pending.keys().next().value : undefined);
  const queue = key && turn.pending.get(key);
  if (!queue || !key) return;
  const at = now();
  let count = 0;
  for (const arrival of queue) {
    if (arrival.end > length) break;
    turn.delays.push(at - arrival.at);
    count++;
  }
  if (count) {
    turn.firstCommitMs ??= Math.round(at - turn.started);
    turn.commits++;
    queue.splice(0, count);
    if (!queue.length) turn.pending.delete(key);
  }
}

export function finishLiveTrace(store: object) {
  const turn = live.get(store);
  if (!turn || turn.settled) return;
  turn.settled = true;
  const { id, arrivals, delays, publishes, boundaries, commits, requests, combined } = turn;
  const p95 = (samples: number[]) => samples.length
    ? Math.round(samples.sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1]!)
    : null;
  const result = {
    id, publishes, boundaries, commits, requests, combined,
    preparedMs: turn.stages.prepared, acceptedMs: turn.stages.accepted,
    firstModelMs: turn.stages.model, firstToolMs: turn.stages.tool,
    deltas: arrivals.length, uncommitted: arrivals.length - delays.length,
    firstTextMs: arrivals.length ? Math.round(arrivals[0]! - turn.started) : null,
    firstCommitMs: turn.firstCommitMs,
    arrivalGapP95Ms: p95(arrivals.slice(1).map((t, i) => t - arrivals[i]!)),
    commitP95Ms: p95(delays),
  };
  log("settled", result);
  turn.pending.clear();
  turn.lengths.clear();
  arrivals.length = delays.length = 0;
  return result;
}

function log(
  stage: StreamTraceStage,
  fields: Record<string, string | number | boolean | null | undefined>,
) {
  if (!enabled()) return;
  const parts = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${value}`);
  console.info(`[stream-ui] ${stage} ${parts.join(" ")}`);
}

/** Start a new traced turn. Call from prepareSend / onNew. */
export function beginStreamTrace(label = "turn"): string {
  if (!enabled()) return "";
  seq += 1;
  const id = `${label}-${seq}`;
  const startedAt = now();
  turn = createStreamTurnTrace(id, startedAt);
  turn.send(startedAt);
  log("send", { id, t: 0 });
  return id;
}

export function traceStream(
  stage: StreamTraceStage,
  length = 0,
  pending = 0,
): void {
  if (!enabled()) return;
  const t = now();
  const id = turn?.id ?? "idle";
  const sinceSend =
    turn !== null ? Math.round(t - turn.snapshot().startedAt) : Math.round(t);

  if (stage === "send") {
    if (!turn) beginStreamTrace();
    else log("send", { id: turn.id, t: sinceSend });
    return;
  }

  if (!turn) {
    log(stage, { id, t: sinceSend, chars: length, pending });
    return;
  }

  if (stage === "delta") {
    const before = turn.snapshot();
    turn.delta(length, t);
    const after = turn.snapshot();
    log("delta", {
      id,
      t: sinceSend,
      chars: length,
      ...(before.firstDeltaAt === null ? { first: 1, gapMs: null } : { gapMs: after.lastGapMs }),
    });
    return;
  }

  if (stage === "paint") {
    const before = turn.snapshot();
    turn.paint(length, t);
    if (before.firstPaintAt === null) {
      log("paint", {
        id,
        t: sinceSend,
        chars: length,
        pending,
        first: 1,
        sinceFirstDeltaMs:
          before.firstDeltaAt !== null
            ? Math.round(t - before.firstDeltaAt)
            : null,
      });
    } else {
      log("paint", { id, t: sinceSend, chars: length, pending });
    }
    return;
  }

  if (stage === "source") {
    turn.source(length, t);
    log("source", { id, t: sinceSend, chars: length, pending });
    return;
  }

  if (stage === "settled") {
    const snapshot = turn.settled(t);
    log("settled", {
      id,
      t: sinceSend,
      deltas: snapshot.deltaCount,
      chars: snapshot.deltaChars,
      firstDeltaMs: firstDeltaMs(snapshot),
      firstPaintMs: firstPaintMs(snapshot),
      lastGapMs: snapshot.lastGapMs,
    });
    turn = null;
    return;
  }
}
