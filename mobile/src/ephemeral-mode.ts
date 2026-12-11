// Client store for mobile Temporary / Ephemeral chat mode.
// When enabled on a fresh chat, sends skip DB chat creation and stamp
// eveEphemeral="true" on clientContext so Pearl does not save history or memory.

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
