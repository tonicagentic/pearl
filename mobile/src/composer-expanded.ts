// Whether the chat composer is expanded (keyboard up / open chrome).
// Fed from thread-composer for toolbar chrome on the parent screen.

let expanded = false;
const listeners = new Set<() => void>();

export function getComposerExpanded(): boolean {
  return expanded;
}

export function setComposerExpanded(next: boolean): void {
  if (next === expanded) return;
  expanded = next;
  for (const listener of listeners) listener();
}

export function subscribeComposerExpanded(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}