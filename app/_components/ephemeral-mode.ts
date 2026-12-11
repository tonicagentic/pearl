"use client";

// Client store for Temporary / Ephemeral chat mode.
// When enabled on a fresh chat, prepareSend skips DB chat creation and stamps
// eveEphemeral="true" on clientContext so the agent skips memory persistence.

let ephemeral = false;
const listeners = new Set<() => void>();

export function getEphemeralMode(): boolean {
  return ephemeral;
}

export function setEphemeralMode(next: boolean): void {
  if (next === ephemeral) return;
  ephemeral = next;
  for (const listener of listeners) listener();
}

export function toggleEphemeralMode(): void {
  setEphemeralMode(!ephemeral);
}

export function subscribeEphemeralMode(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
