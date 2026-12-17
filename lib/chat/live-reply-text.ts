/**
 * Per-delta reply text ahead of SessionStore snapshots.
 *
 * eve only folds `content.delta` into `snapshot.messages` at NDJSON line
 * boundaries (`endOfLine`). `onEvent` still fires every delta — accumulate
 * here so clients can paint smaller chunks while the line is still open.
 *
 * Each session key owns its own buffer so concurrent chats cannot mix text
 * into the open thread. Buffer state updates immediately; listener notifies
 * coalesce to roughly one display frame (~8ms) so React does not re-render
 * per token. Structural events call `flushLiveReplyPublish` immediately.
 */

import {
  FRAME_MS,
  type CoalesceScheduler,
} from "../stream-coalescer";

export type LiveReplySessionKey = object;

type LivePart = { readonly kind: "text"; text: string };

type LiveReplyState = {
  readonly turnId: string | null;
  /** Cumulative text, including prefixes already committed by the snapshot. */
  readonly parts: ReadonlyMap<string, LivePart>;
  /** Only parts still ahead of the snapshot need an overlay. */
  readonly order: readonly string[];
  /**
   * partIds that announced an explicit non-text kind (e.g. reasoning).
   * Follow-up deltas often omit `kind`; keep rejecting those so reasoning
   * tails do not leak into the visible reply overlay.
   */
  readonly nonTextPartIds: ReadonlySet<string>;
  readonly version: number;
};

type SessionBucket = {
  state: LiveReplyState;
  beforeOpenLine?: LiveReplyState;
  readonly listeners: Set<() => void>;
  /** True when state changed since the last listener notify. */
  dirty: boolean;
  cancel: (() => void) | null;
};

const buckets = new WeakMap<LiveReplySessionKey, SessionBucket>();
/** Strong refs for test reset only — WeakMap entries are otherwise GC'd. */
const testKeys = process.env.NODE_ENV === "test" ? new Set<LiveReplySessionKey>() : null;

const EMPTY_STATE: LiveReplyState = {
  turnId: null,
  parts: new Map(),
  order: [],
  nonTextPartIds: new Set(),
  version: 0,
};

let publishScheduler: CoalesceScheduler | null = null;
let publishIntervalMs = FRAME_MS;

function defaultPublishScheduler(): CoalesceScheduler {
  return {
    schedule(fn, ms) {
      if (
        typeof requestAnimationFrame === "function" &&
        typeof cancelAnimationFrame === "function"
      ) {
        const id = requestAnimationFrame(() => fn());
        return () => cancelAnimationFrame(id);
      }
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
  };
}

function scheduler(): CoalesceScheduler {
  return publishScheduler ?? defaultPublishScheduler();
}

/** Test / harness hook — inject a sync or fake-clock scheduler. */
export function __setLiveReplyPublishSchedulerForTests(
  next: CoalesceScheduler | null,
  intervalMs: number = FRAME_MS,
): void {
  publishScheduler = next;
  publishIntervalMs = intervalMs;
}

function emptyPartsState(
  turnId: string | null,
  version: number,
): LiveReplyState {
  return {
    turnId,
    parts: new Map(),
    order: [],
    nonTextPartIds: new Set(),
    version,
  };
}

function bucketFor(key: LiveReplySessionKey): SessionBucket {
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = {
      state: emptyPartsState(null, 0),
      listeners: new Set(),
      dirty: false,
      cancel: null,
    };
    buckets.set(key, bucket);
    testKeys?.add(key);
  }
  return bucket;
}

function notifyListeners(bucket: SessionBucket): void {
  bucket.dirty = false;
  for (const listener of bucket.listeners) listener();
}

function schedulePublish(key: LiveReplySessionKey): void {
  const bucket = bucketFor(key);
  bucket.dirty = true;
  if (bucket.cancel) return;
  bucket.cancel = scheduler().schedule(() => {
    bucket.cancel = null;
    if (!bucket.dirty) return;
    notifyListeners(bucket);
  }, publishIntervalMs);
}

/**
 * Flush a pending publish for one session immediately (structural events:
 * tool start/end, content.completed, turn settle, error, stream end).
 */
export function flushLiveReplyPublish(key: LiveReplySessionKey): void {
  const bucket = buckets.get(key);
  if (!bucket) return;
  if (bucket.cancel) {
    bucket.cancel();
    bucket.cancel = null;
  }
  if (bucket.dirty) {
    notifyListeners(bucket);
  }
}

function commit(
  key: LiveReplySessionKey,
  next: LiveReplyState,
  options?: { readonly immediate?: boolean },
): void {
  const bucket = bucketFor(key);
  bucket.state = next;
  if (options?.immediate) {
    if (bucket.cancel) {
      bucket.cancel();
      bucket.cancel = null;
    }
    bucket.dirty = true;
    notifyListeners(bucket);
    return;
  }
  schedulePublish(key);
}

/** Call before applying each event. States are immutable, so keeping a
 * checkpoint for an unfinished line doesn't copy the accumulating text. */
export function trackLiveReplyLine(key: LiveReplySessionKey, endOfLine?: boolean): void {
  if (endOfLine === false) {
    const bucket = bucketFor(key);
    bucket.beforeOpenLine ??= bucket.state;
  } else {
    const bucket = buckets.get(key);
    if (bucket) bucket.beforeOpenLine = undefined;
  }
}

/** Roll back only what eve will replay. Keep committed prefixes, non-text
 * part identities and the reveal state of words already on screen. */
export function discardLiveReplyLine(key: LiveReplySessionKey): void {
  const bucket = buckets.get(key);
  const prior = bucket?.beforeOpenLine;
  if (!bucket || !prior) return;
  bucket.beforeOpenLine = undefined;
  if (prior !== bucket.state) {
    commit(key, { ...prior, version: bucket.state.version + 1 });
  }
}

/**
 * True when this partId should accumulate as assistant reply text.
 * Explicit non-text kinds are remembered so later omitted-kind deltas
 * for the same partId stay rejected (eve often tags only the first chunk).
 */
function isTextPart(
  state: LiveReplyState,
  partId: string,
  kind: string | undefined,
): { readonly accept: boolean; readonly markNonText: boolean } {
  if (kind === "text") return { accept: true, markNonText: false };
  if (kind && kind !== "text") {
    return { accept: false, markNonText: true };
  }
  if (state.nonTextPartIds.has(partId)) {
    return { accept: false, markNonText: false };
  }
  const existing = state.parts.get(partId);
  if (existing) {
    return { accept: existing.kind === "text", markNonText: false };
  }
  // eve often omits `kind` on every content.delta (including the first).
  // Unknown partId with missing kind → text.
  return { accept: true, markNonText: false };
}

/**
 * Fold a `content.delta` into the live buffer for one session. Ignores
 * non-text kinds (reasoning, etc.). A new turnId replaces prior parts.
 * State updates immediately; listeners notify on the next frame.
 */
export function pushLiveReplyDelta(
  key: LiveReplySessionKey,
  event: {
    readonly turnId?: string;
    readonly partId: string;
    readonly kind?: string;
    readonly delta: string;
  },
): void {
  const { partId, delta, kind, turnId } = event;
  if (!partId || typeof delta !== "string" || delta.length === 0) return;

  const bucket = bucketFor(key);
  let state = bucket.state;

  // A new turn replaces the previous buffer so stale parts do not linger.
  if (
    turnId !== undefined &&
    state.turnId !== null &&
    turnId !== state.turnId
  ) {
    state = emptyPartsState(turnId, state.version);
  }

  const decision = isTextPart(state, partId, kind);
  const nextTurnId = turnId ?? state.turnId;

  if (!decision.accept) {
    // Remember non-text partIds and stamp turnId even with no text emit, so
    // omitted-kind tails stay rejected and a later turnId can clear memory.
    const needsNonText =
      decision.markNonText && !state.nonTextPartIds.has(partId);
    if (needsNonText || nextTurnId !== state.turnId) {
      const nonTextPartIds = needsNonText
        ? new Set(state.nonTextPartIds).add(partId)
        : state.nonTextPartIds;
      bucket.state = {
        ...state,
        turnId: nextTurnId,
        nonTextPartIds,
      };
      // No version bump / publish — UI text did not change.
    }
    return;
  }

  const parts = new Map(state.parts);
  const prev = parts.get(partId);
  parts.set(partId, {
    kind: "text",
    text: (prev?.text ?? "") + delta,
  });
  const order = state.order.includes(partId) ? state.order : [...state.order, partId];

  commit(key, {
    turnId: nextTurnId,
    parts,
    order,
    nonTextPartIds: state.nonTextPartIds,
    version: state.version + 1,
  });
}

/**
 * Seed the live overlay with already-generated text from a catch-up hold.
 * Replaces any existing buffer for this session so the backlog paints in one shot.
 */
export function seedLiveReplyParts(
  key: LiveReplySessionKey,
  input: {
    readonly turnId?: string | null;
    readonly parts: readonly { readonly id: string; readonly text: string }[];
  },
  options: { readonly immediate: boolean } = { immediate: true },
): void {
  if (input.parts.length === 0) return;
  const parts = new Map<string, LivePart>();
  const order: string[] = [];
  for (const part of input.parts) {
    if (!part.id || part.text.length === 0) continue;
    parts.set(part.id, { kind: "text", text: part.text });
    order.push(part.id);
  }
  if (order.length === 0) return;
  const bucket = bucketFor(key);
  const seededTurn = input.turnId ?? null;
  // Same-turn catch-up must keep reasoning partIds. Wiping them lets the
  // omitted-kind tail of a reasoning part paint as reply text after seed.
  const keepNonText =
    bucket.state.turnId === null ||
    seededTurn === null ||
    bucket.state.turnId === seededTurn;
  commit(
    key,
    {
      turnId: seededTurn,
      parts,
      order,
      nonTextPartIds: keepNonText ? bucket.state.nonTextPartIds : new Set(),
      version: bucket.state.version + 1,
    },
    options,
  );
}

/**
 * Fold one content.delta into the live buffer or the catch-up hold.
 *
 * Explicit non-text kinds are routed "ignore" before they reach the buffer.
 * Eve tags kind on the first chunk only, so that announce must still be
 * recorded — otherwise the omitted-kind tail is accepted as reply text.
 */
export function absorbContentDelta(
  key: LiveReplySessionKey,
  route: "push" | "hold" | "ignore",
  event: {
    readonly turnId?: string;
    readonly partId: string;
    readonly kind?: string;
    readonly delta: string;
  },
): "buffer" | "hold" | "drop" {
  if (route === "ignore" || route === "push") {
    pushLiveReplyDelta(key, event);
    return "buffer";
  }
  const bucket = buckets.get(key);
  if (bucket?.state.nonTextPartIds.has(event.partId)) return "drop";
  return "hold";
}

/** Drop live text and its committed prefixes when a turn ends. */
export function clearLiveReplyText(key: LiveReplySessionKey): void {
  const bucket = buckets.get(key);
  if (!bucket) return;
  if (
    bucket.state.parts.size === 0 &&
    bucket.state.nonTextPartIds.size === 0 &&
    bucket.state.version === 0
  ) {
    return;
  }
  commit(
    key,
    emptyPartsState(null, bucket.state.version + 1),
    { immediate: true },
  );
}

/**
 * Retire the overlay, not the prefix: the next delta on this part is a
 * suffix. Clearing the turn here would also forget omitted-kind reasoning.
 */
export function reconcileLiveReplyWithSnapshot(
  key: LiveReplySessionKey,
  messages: readonly {
    readonly role: string;
    readonly metadata?: { readonly turnId?: string };
    readonly parts?: readonly {
      readonly id?: string;
      readonly type?: string;
      readonly text?: string;
    }[];
  }[],
): void {
  const bucket = buckets.get(key);
  if (!bucket || bucket.state.order.length === 0) return;
  const state = bucket.state;
  const last = messages[messages.length - 1];
  if (!last || last.role !== "assistant" || !last.parts) return;
  if (state.turnId && last.metadata?.turnId && state.turnId !== last.metadata.turnId) return;

  const textParts = last.parts.filter(
    (part) => part.type === "text" && typeof part.text === "string",
  );

  const order: string[] = [];
  let parts: Map<string, LivePart> | undefined;
  for (const partId of state.order) {
    const live = state.parts.get(partId);
    if (!live) continue;
    const byId = textParts.find((part) => part.id === partId);
    const snapText =
      typeof byId?.text === "string"
        ? byId.text
        : // Projection sometimes omits part ids — accept any text that
          // already covers the live buffer so settle does not strand overlay.
          textParts.find(
            (part) =>
              !part.id && typeof part.text === "string" &&
              part.text.length >= live.text.length &&
              (part.text === live.text ||
                part.text.endsWith(live.text) ||
                live.text.endsWith(part.text)),
          )?.text ?? "";
    if (snapText.length < live.text.length) {
      order.push(partId);
    } else if (snapText !== live.text) {
      // A reconnect can replay just the suffix of an already saved part.
      parts ??= new Map(state.parts);
      parts.set(partId, { kind: "text", text: snapText });
    }
  }
  if (order.length !== state.order.length) {
    commit(key, { ...state, order, parts: parts ?? state.parts, version: state.version + 1 });
  }
}

export function getLiveReplyVersion(key: LiveReplySessionKey): number {
  return buckets.get(key)?.state.version ?? 0;
}

/** Read one mounted text leaf without rebuilding the thread or allocating an
 * overlay array. Keep its committed prefix available during adapter handoff. */
export function getLivePartText(key: LiveReplySessionKey, turnId: string, partId: string) {
  const state = buckets.get(key)?.state;
  if (state?.turnId !== turnId || state.nonTextPartIds.has(partId)) return undefined;
  return state.parts.get(partId)?.text;
}

export function getLiveReplyTurnId(
  key: LiveReplySessionKey,
): string | null {
  return buckets.get(key)?.state.turnId ?? null;
}

export function getLiveReplyParts(key: LiveReplySessionKey): readonly {
  readonly id: string;
  readonly text: string;
  readonly turnId: string | null;
}[] {
  const state = buckets.get(key)?.state;
  if (!state) return [];
  return state.order
    .map((id) => {
      const part = state.parts.get(id);
      return part
        ? { id, text: part.text, turnId: state.turnId }
        : null;
    })
    .filter(
      (
        part,
      ): part is { id: string; text: string; turnId: string | null } =>
        part !== null,
    );
}

/**
 * Combined text of all live parts (web StreamingMarkdownText / thinking gate).
 */
export function getLiveReplyText(key: LiveReplySessionKey): string {
  return getLiveReplyParts(key)
    .map((part) => part.text)
    .join("");
}

export function subscribeLiveReplyText(
  key: LiveReplySessionKey,
  listener: () => void,
): () => void {
  const bucket = bucketFor(key);
  bucket.listeners.add(listener);
  return () => {
    bucket.listeners.delete(listener);
  };
}

/** Test helper. */
export function __resetLiveReplyTextForTests(): void {
  if (!testKeys) return;
  for (const key of testKeys) {
    const bucket = buckets.get(key);
    if (bucket?.cancel) {
      bucket.cancel();
      bucket.cancel = null;
    }
    buckets.delete(key);
  }
  testKeys.clear();
  publishScheduler = null;
  publishIntervalMs = FRAME_MS;
}
