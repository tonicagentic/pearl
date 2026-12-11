import { useSyncExternalStore } from "react";

type Listener = () => void;

const listeners = new Set<Listener>();
let timer: ReturnType<typeof setInterval> | null = null;
let currentNow = Date.now();

function startTimer(): void {
  if (timer !== null) return;
  currentNow = Date.now();
  timer = setInterval(() => {
    currentNow = Date.now();
    for (const listener of listeners) {
      listener();
    }
  }, 1000);
}

function stopTimer(): void {
  if (timer === null) return;
  clearInterval(timer);
  timer = null;
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  startTimer();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopTimer();
    }
  };
}

function subscribeNoop(): () => void {
  return () => {};
}

function getSnapshot(): number {
  return currentNow;
}

/**
 * Shared 1-second clock for live elapsed-time badges.
 *
 * All mounted consumers share a single `setInterval` while `enabled` is true,
 * batching their React re-renders together and stopping the timer completely
 * once no live indicator is subscribed.
 */
export function useSecondTick(enabled: boolean): number {
  return useSyncExternalStore(
    enabled ? subscribe : subscribeNoop,
    getSnapshot,
    getSnapshot,
  );
}
