import { useEffect, useState } from "react";
import { searchChats, type ChatListItem } from "@/src/chats-client";
import { useNetworkStatus } from "@/src/network-status";
import { subscribeLocal } from "@/src/offline/store";

/** Keep results tied to the query that produced them, including during debounce. */
export function useChatSearch(query: string, delayMs: number) {
  const { offline } = useNetworkStatus();
  const [result, setResult] = useState<{
    query: string;
    hits: readonly ChatListItem[];
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    const search = async () => {
      try {
        const hits = await searchChats(query, offline);
        if (!cancelled) setResult({ query, hits, failed: false });
      } catch {
        if (!cancelled) setResult({ query, hits: [], failed: true });
      }
    };
    const timer = setTimeout(search, offline ? 0 : delayMs);
    const unsubscribe = offline ? subscribeLocal(search) : undefined;
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe?.();
    };
  }, [delayMs, query, offline]);

  const current = result?.query === query ? result : null;
  return {
    hits: current?.hits ?? null,
    loading: !!query && !current,
    failed: current?.failed ?? false,
  };
}
