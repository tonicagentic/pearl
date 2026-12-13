/**
 * Wall-clock upgrade to "Still connecting…" when transport has not yet
 * acknowledged a turn. Scoped per session key so concurrent chats cannot
 * cancel or corrupt each other's connection watch.
 */

import {
  QUICK_CONNECTING_LABEL,
  QUICK_CONNECTING_LATE_MS,
  QUICK_STILL_CONNECTING_LABEL,
} from "./quick-path-ui.ts";
import {
  DEFAULT_THINKING_LABEL,
  PLANNING_NEXT_MOVES_LABEL,
} from "../stream-thinking-state.ts";
import {
  getWaitingLabel,
  setTransportPhase,
  setWaitingLabel,
  type WaitingSessionKey,
} from "../waiting-label.ts";

type ConnectingWatchBucket = {
  cancelLate: (() => void) | null;
  sawFirstSignal: boolean;
};

const DEFAULT_WATCH_KEY: WaitingSessionKey = { id: "default-connecting-watch" };
const watchBuckets = new WeakMap<WaitingSessionKey, ConnectingWatchBucket>();

function resolveWatchKey(key?: WaitingSessionKey | null): WaitingSessionKey {
  return key ?? DEFAULT_WATCH_KEY;
}

function watchBucketFor(key?: WaitingSessionKey | null): ConnectingWatchBucket {
  const resolved = resolveWatchKey(key);
  let bucket = watchBuckets.get(resolved);
  if (!bucket) {
    bucket = { cancelLate: null, sawFirstSignal: false };
    watchBuckets.set(resolved, bucket);
  }
  return bucket;
}

const OPAQUE_LABELS = new Set([
  PLANNING_NEXT_MOVES_LABEL,
  DEFAULT_THINKING_LABEL,
  QUICK_CONNECTING_LABEL,
  QUICK_STILL_CONNECTING_LABEL,
]);

function isOpaqueWaitingLabel(label: string): boolean {
  return OPAQUE_LABELS.has(label.trim());
}

/** Call once the network send begins. */
export function beginConnectingLateWatch(
  onLate?: () => void,
  ms: number = QUICK_CONNECTING_LATE_MS,
  key?: WaitingSessionKey | null,
): void {
  cancelConnectingLateWatch(key);
  const bucket = watchBucketFor(key);
  bucket.sawFirstSignal = false;
  setTransportPhase("sending", key);

  const fire =
    onLate ??
    (() => {
      if (bucket.sawFirstSignal) return;
      setTransportPhase("stalled", key);
      if (!isOpaqueWaitingLabel(getWaitingLabel(key))) return;
      setWaitingLabel(QUICK_STILL_CONNECTING_LABEL, key);
    });

  const timer = setTimeout(() => {
    bucket.cancelLate = null;
    fire();
  }, ms);
  bucket.cancelLate = () => clearTimeout(timer);
}

/**
 * Any server ack or stream event (`delivery.consumed`, `turn.started`,
 * `model.started`, `context.started`, `call.*`, or any `content.delta`
 * including reasoning) marks transport connected and clears any stale
 * "Still connecting…" label so it cannot linger into inter-tool pauses.
 */
export function noteConnectingFirstSignal(
  key?: WaitingSessionKey | null,
): void {
  const bucket = watchBucketFor(key);
  bucket.sawFirstSignal = true;
  if (bucket.cancelLate) {
    bucket.cancelLate();
    bucket.cancelLate = null;
  }
  setTransportPhase("connected", key);
  if (getWaitingLabel(key) === QUICK_STILL_CONNECTING_LABEL) {
    setWaitingLabel(PLANNING_NEXT_MOVES_LABEL, key);
  }
}

export function cancelConnectingLateWatch(
  key?: WaitingSessionKey | null,
): void {
  const bucket = watchBucketFor(key);
  if (bucket.cancelLate) {
    bucket.cancelLate();
    bucket.cancelLate = null;
  }
  bucket.sawFirstSignal = false;
  setTransportPhase("idle", key);
}
