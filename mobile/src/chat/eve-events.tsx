import {
  createContext,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { useActiveChat } from "../chat-context";

/**
 * Shared events for the open chat tree. ChatScreen publishes the snapshot it
 * already subscribed to so timeline rows / task cards do not each open another
 * store listener (and so SubagentRunsProvider can sit under chat, not the app root).
 */
const EveEventsContext = createContext<readonly unknown[] | null>(null);

export function EveEventsProvider({
  events,
  children,
}: {
  readonly events: readonly unknown[];
  readonly children: ReactNode;
}) {
  return (
    <EveEventsContext.Provider value={events}>
      {children}
    </EveEventsContext.Provider>
  );
}

/**
 * The active chat's authoritative eve event stream (subagent runs, turn
 * timings — the same events the web's session timeline and task cards
 * consume). Prefers EveEventsProvider when mounted; otherwise subscribes to
 * the active store (reference-stable between publishes).
 */
export function useEveEvents(): readonly unknown[] {
  const fromProvider = useContext(EveEventsContext);
  const { store } = useActiveChat();
  const fromStore = useSyncExternalStore(
    (cb) => (fromProvider != null ? () => {} : store.subscribe(cb)),
    () => (fromProvider != null ? fromProvider : store.snapshot.events),
    () => (fromProvider != null ? fromProvider : store.snapshot.events),
  );
  return fromProvider ?? fromStore;
}
