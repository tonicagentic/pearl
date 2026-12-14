import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { ThreadMessageLike } from "@assistant-ui/react-native";
import type { SessionStoreSnapshot } from "eve/client";
import {
  getLiveReplyParts,
  getLiveReplyVersion,
  reconcileLiveReplyWithSnapshot,
  subscribeLiveReplyText,
} from "@/src/live-reply-text";
import { applyLiveReplyOverlay } from "@/src/apply-live-reply";
import { traceLiveTick } from "@/src/stream-trace";

// Project the first word and part/turn changes through the runtime, so the
// timeline, tools and thinking handoff stay in sync. After that, existing
// text leaves can read their own intra-line growth without updating FlatList.
export function overlayRevision(store: object, base: ThreadMessageLike[]) {
  const last = base.at(-1);
  const turnId = last?.metadata?.custom?.turnId;
  const content = last?.content;
  if (last?.role === "assistant" && last.status?.type === "running" &&
      typeof turnId === "string" && Array.isArray(content) &&
      getLiveReplyParts(store).every(part => part.turnId === turnId &&
        content.some(p => p.type === "text" && p.id === part.id && /\S+\s/.test(p.text)))) {
    return 0;
  }
  return getLiveReplyVersion(store);
}

/** Same publication, snapshot reconciliation and projection in chat and replay. */
export function useLiveReplyOverlay(
  store: object,
  messages: SessionStoreSnapshot["messages"],
  base: ThreadMessageLike[],
) {
  const subscribe = useCallback((notify: () => void) =>
    subscribeLiveReplyText(store, () => {
      if (__DEV__) traceLiveTick(store, "publishes");
      notify();
    }), [store]);
  const version = useSyncExternalStore(
    subscribe, () => overlayRevision(store, base), () => getLiveReplyVersion(store),
  );
  useEffect(() => {
    reconcileLiveReplyWithSnapshot(store, messages);
  }, [messages, store]);
  return useMemo(() => {
    if (!version) return base;
    return applyLiveReplyOverlay(
      base as Parameters<typeof applyLiveReplyOverlay>[0],
      getLiveReplyParts(store),
    ) as ThreadMessageLike[];
  }, [base, store, version]);
}
