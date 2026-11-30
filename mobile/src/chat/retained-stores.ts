import type { SessionStore } from "eve/client";
import type { ChatBinding } from "./binding";
import { RETAINED_STORE_LIMIT } from "./constants";

export function releaseRetainedStore(
  chatId: string,
  candidate: SessionStore,
  bindings: WeakMap<SessionStore, ChatBinding>,
  retainedStores: Map<string, SessionStore>,
): void {
  const binding = bindings.get(candidate);
  binding?.stopObserving?.();
  if (binding) binding.stopObserving = null;
  if (retainedStores.get(chatId) === candidate) {
    retainedStores.delete(chatId);
  }
}

/** Drop oldest safe stores until size ≤ RETAINED_STORE_LIMIT (or none are safe). */
export function evictRetainedOverflow(input: {
  readonly bindings: WeakMap<SessionStore, ChatBinding>;
  readonly retainedStores: Map<string, SessionStore>;
  readonly activeStore: SessionStore | null;
  readonly release: (chatId: string, candidate: SessionStore) => void;
}): void {
  const { bindings, retainedStores, activeStore, release } = input;
  if (retainedStores.size <= RETAINED_STORE_LIMIT) return;
  for (const [chatId, candidate] of retainedStores) {
    if (activeStore === candidate) continue;
    const binding = bindings.get(candidate);
    if (!binding?.id || binding.pendingMessage || binding.syncFailed) {
      continue;
    }
    if (candidate.snapshot.status !== "idle") continue;
    // Sync queue must be quiet; re-check after it settles.
    void binding.queue.then(() => {
      if (retainedStores.size <= RETAINED_STORE_LIMIT) return;
      if (activeStore === candidate) return;
      if (binding.pendingMessage || binding.syncFailed) return;
      if (candidate.snapshot.status !== "idle") return;
      if (retainedStores.get(chatId) !== candidate) return;
      release(chatId, candidate);
      evictRetainedOverflow(input);
    });
    // One async candidate at a time (oldest safe); recurse after settle.
    return;
  }
  // Nothing safe to drop — leave size > limit until a later idle finish.
}

/** Mark chatId as most-recently used and evict overflow if needed. */
export function touchRetainedMap(input: {
  readonly chatId: string;
  readonly next: SessionStore;
  readonly bindings: WeakMap<SessionStore, ChatBinding>;
  readonly retainedStores: Map<string, SessionStore>;
  readonly evict: () => void;
}): void {
  const { chatId, next, bindings, retainedStores, evict } = input;
  const previous = retainedStores.get(chatId);
  retainedStores.delete(chatId);
  if (previous && previous !== next) {
    const binding = bindings.get(previous);
    binding?.stopObserving?.();
    if (binding) binding.stopObserving = null;
  }
  retainedStores.set(chatId, next);
  evict();
}