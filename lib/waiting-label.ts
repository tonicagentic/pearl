/**
 * Per-session ephemeral pre-content waiting label & transport phase.
 *
 * Scoped by session key (`WeakMap`) so switching chats while a turn is running
 * in the background cannot bleed or reset another chat's live status. Callers
 * that omit a key share the default web slot.
 */

import { PLANNING_NEXT_MOVES_LABEL } from "./stream-thinking-state.ts";

export type TurnTransportPhase = "idle" | "sending" | "stalled" | "connected";

export type WaitingSessionKey = object;

type WaitingBucket = {
  label: string;
  transportPhase: TurnTransportPhase;
  readonly listeners: Set<() => void>;
};

const DEFAULT_WAITING_KEY: WaitingSessionKey = { id: "default-waiting-slot" };
const buckets = new WeakMap<WaitingSessionKey, WaitingBucket>();

function resolveKey(key?: WaitingSessionKey | null): WaitingSessionKey {
  return key ?? DEFAULT_WAITING_KEY;
}

function bucketFor(key?: WaitingSessionKey | null): WaitingBucket {
  const resolved = resolveKey(key);
  let bucket = buckets.get(resolved);
  if (!bucket) {
    bucket = {
      label: PLANNING_NEXT_MOVES_LABEL,
      transportPhase: "idle",
      listeners: new Set(),
    };
    buckets.set(resolved, bucket);
  }
  return bucket;
}

function notify(bucket: WaitingBucket): void {
  for (const listener of bucket.listeners) listener();
}

export function getWaitingLabel(key?: WaitingSessionKey | null): string {
  return bucketFor(key).label;
}

export function setWaitingLabel(
  next: string,
  key?: WaitingSessionKey | null,
): void {
  if (!next.trim()) return;
  const bucket = bucketFor(key);
  if (next === bucket.label) return;
  bucket.label = next;
  notify(bucket);
}

export function resetWaitingLabel(key?: WaitingSessionKey | null): void {
  const bucket = bucketFor(key);
  if (
    bucket.label === PLANNING_NEXT_MOVES_LABEL &&
    bucket.transportPhase === "idle"
  ) {
    return;
  }
  bucket.label = PLANNING_NEXT_MOVES_LABEL;
  bucket.transportPhase = "idle";
  notify(bucket);
}

export function getTransportPhase(
  key?: WaitingSessionKey | null,
): TurnTransportPhase {
  return bucketFor(key).transportPhase;
}

export function setTransportPhase(
  phase: TurnTransportPhase,
  key?: WaitingSessionKey | null,
): void {
  const bucket = bucketFor(key);
  if (bucket.transportPhase === phase) return;
  bucket.transportPhase = phase;
  notify(bucket);
}

export function subscribeWaitingLabel(
  listener: () => void,
  key?: WaitingSessionKey | null,
): () => void {
  const bucket = bucketFor(key);
  bucket.listeners.add(listener);
  return () => {
    bucket.listeners.delete(listener);
  };
}
