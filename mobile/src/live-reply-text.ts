import { createContext, useCallback, useSyncExternalStore } from "react";
import { getLivePartText, subscribeLiveReplyText } from "../../lib/chat/live-reply-text";

export const LiveReplyContext = createContext<object | null>(null);
const noop = () => {};

/** Once a text part exists, only that part needs intra-line updates. */
export function useLivePartText(
  store: object | null, turnId: unknown, partId: string | undefined, projected: string,
) {
  const subscribe = useCallback((notify: () => void) => (
    store && typeof turnId === "string" && partId
      ? subscribeLiveReplyText(store, notify)
      : noop
  ), [store, turnId, partId]);
  const read = () => {
    const live = store && typeof turnId === "string" && partId
      ? getLivePartText(store, turnId, partId) : undefined;
    return live && live.length > projected.length ? live : projected;
  };
  return useSyncExternalStore(subscribe, read, () => projected);
}

/**
 * Re-export shared live reply buffer (frame-coalesced publishes).
 * Prefer importing from `@/lib/chat/live-reply-text` in new code.
 */
export {
  __resetLiveReplyTextForTests,
  __setLiveReplyPublishSchedulerForTests,
  absorbContentDelta,
  clearLiveReplyText,
  flushLiveReplyPublish,
  getLiveReplyParts,
  getLiveReplyText,
  getLiveReplyTurnId,
  getLiveReplyVersion,
  pushLiveReplyDelta,
  reconcileLiveReplyWithSnapshot,
  seedLiveReplyParts,
  subscribeLiveReplyText,
  type LiveReplySessionKey,
} from "../../lib/chat/live-reply-text";
