import type { ClientSessionState, SessionStore } from "eve/client";
import { failedSubmission } from "../send-feedback";

type Warmup = {
  ready: Promise<void>;
  retire: (session: ClientSessionState) => Promise<void>;
  timer?: ReturnType<typeof setTimeout>;
  stopWaiting?: () => void;
};

const unused = new WeakMap<SessionStore, Warmup>();
const prepared = new WeakSet<SessionStore>();

export function hasUnusedPrewarm(store: SessionStore) {
  return unused.has(store);
}

export function pendingPrewarm(store: SessionStore) {
  return unused.get(store)?.ready;
}

/** Only a native text edit can start this. A restored session is never ours to end. */
export function prewarmOnIntent(store: SessionStore, retire: Warmup["retire"]) {
  const { status, session, events, messages } = store.snapshot;
  if (status !== "idle" || prepared.has(store)) return;
  if (!session && (events.length || messages.length)) return;
  prepared.add(store);
  if (session) {
    void store.prewarm().catch(() => {});
    return;
  }
  const warm: Warmup = { ready: Promise.resolve(), retire };
  unused.set(store, warm);
  warm.ready = store.prewarm().catch(() => {
    // A failed create sets the native store's error. Don't disturb a send
    // which took ownership while creation was still in flight.
    if (unused.get(store) !== warm) return;
    unused.delete(store);
    clearTimeout(warm.timer);
    if (!store.snapshot.session && store.snapshot.status === "idle") store.newSession();
  });
  warm.timer = setTimeout(() => abandonPrewarm(store), 5 * 60_000);
}

/** Only an allowed preparation can bind a new session. */
export function claimPrewarm(store: SessionStore) {
  const warm = unused.get(store);
  if (!warm) return;
  unused.delete(store);
  clearTimeout(warm.timer);
  warm.stopWaiting?.();
  return warm.ready;
}

export function abandonPrewarm(store: SessionStore) {
  const warm = unused.get(store);
  if (!warm) return;
  clearTimeout(warm.timer);
  void warm.ready.then(async () => {
    if (unused.get(store) !== warm) return;
    const { session, status, events, messages } = store.snapshot;
    // Native send marks the store busy before prepareSend. If the user
    // navigates away during preparation, wait for its decision.
    if (status === "busy") {
      warm.stopWaiting ??= store.subscribe(() => {
        if (store.snapshot.status !== "idle") return;
        warm.stopWaiting?.();
        abandonPrewarm(store);
      });
      return;
    }
    unused.delete(store);
    if (!session || status !== "idle" || events.length || !messages.every(failedSubmission)) return;
    // Detach first. Retire only the fixed old id so a racing send can never
    // reach the ending session, or have its replacement ended accidentally.
    store.newSession();
    await warm.retire(session);
  }).catch(() => { /* An abandoned remote session also has a server TTL. */ });
}
