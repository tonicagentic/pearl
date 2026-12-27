import { useCallback, useMemo, useState } from "react";
import type { SessionStore, SessionStoreSnapshot } from "eve/client";
import { activeTurn, conversation, delivery, session, turn } from "eve/events";
import {
  EMPTY_REPLY_NOTICE, expectedReplyState, latestEmptyReply, type ExpectedReply,
} from "../../../lib/chat/empty-turn";

type Expectation = {
  readonly key: object;
  readonly receipt?: ExpectedReply;
};
const NO_EXPECTATIONS: readonly Expectation[] = [];

function observeReply(snapshot: SessionStoreSnapshot, receipt: ExpectedReply | undefined) {
  // Select with mobile's eve instance; SessionView is opaque and instance-local.
  const received = receipt ? delivery(snapshot.view, receipt.deliveryId) : undefined;
  return expectedReplyState({
    ...snapshot,
    received,
    expectedTurn: received?.turnId ? turn(snapshot.view, received.turnId) : undefined,
    hasOpenTurn: activeTurn(snapshot.view) !== undefined,
    sessionEnded: session(snapshot.view).status === "ended",
  }, receipt);
}

/** Local sends may queue behind each other; never share their reply lifecycle. */
export function useExpectedReplies(store: SessionStore, snapshot: SessionStoreSnapshot) {
  const [byStore, setByStore] = useState(() => new Map<SessionStore, readonly Expectation[]>());
  const expected = byStore.get(store) ?? NO_EXPECTATIONS;
  const states = useMemo(
    () => expected.map((entry) => ({ entry, state: observeReply(snapshot, entry.receipt) })),
    [expected, snapshot],
  );
  const emptyReplyError = useMemo(() => {
    if (snapshot.status !== "idle" || snapshot.error || !snapshot.session) return null;
    const locallyExpected = states.at(-1);
    if (locallyExpected) {
      if (locallyExpected.state !== "empty" || !locallyExpected.entry.receipt) return null;
      const received = delivery(snapshot.view, locallyExpected.entry.receipt.deliveryId);
      return received?.turnId === conversation(snapshot.view).at(-1)?.turnId ? EMPTY_REPLY_NOTICE : null;
    }
    return latestEmptyReply(snapshot.events) ? EMPTY_REPLY_NOTICE : null;
  }, [snapshot.status, snapshot.error, snapshot.session, snapshot.events, snapshot.view, states]);

  const begin = useCallback((source: SessionStore, key: object) => {
    const currentSnapshot = source.snapshot;
    setByStore((current) => {
      // A new send dismisses old terminal notices, not other queued replies.
      const pending = (current.get(source) ?? []).filter((entry) =>
        entry.key !== key && observeReply(currentSnapshot, entry.receipt) === "pending"
      );
      return new Map(current).set(source, [...pending, { key }]);
    });
  }, []);

  const accept = useCallback((source: SessionStore, key: object, receipt: ExpectedReply) => {
    setByStore((current) => {
      const entries = current.get(source);
      if (!entries?.some((entry) => entry.key === key)) return current;
      return new Map(current).set(source, entries.map((entry) =>
        entry.key === key ? { key, receipt } : entry
      ));
    });
  }, []);

  const forget = useCallback((source: SessionStore, key: object) => {
    setByStore((current) => {
      const entries = current.get(source);
      if (!entries?.some((entry) => entry.key === key)) return current;
      const remaining = entries.filter((entry) => entry.key !== key);
      const next = new Map(current);
      if (remaining.length) next.set(source, remaining);
      else next.delete(source);
      return next;
    });
  }, []);

  // Completed entries are pruned on the next begin, not by a render effect.
  // Empty entries remain observable so late matching output hides the notice.

  return {
    begin,
    accept,
    forget,
    expectingAssistant: states.some(({ state }) => state === "pending"),
    emptyReplyError,
  };
}
