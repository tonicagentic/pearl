import { useEffect, useState } from "react";
import { searchChats, type ChatListItem } from "@/src/chats-client";

/** Keep results tied to the query that produced them, including during debounce. */
export function useChatSearch(query: string, delayMs: number) {
  const [result, setResult] = useState<{
    query: string;
    hits: readonly ChatListItem[];
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const hits = await searchChats(query);
        if (!cancelled) setResult({ query, hits, failed: false });
      } catch {
        if (!cancelled) setResult({ query, hits: [], failed: true });
      }
    }, delayMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [delayMs, query]);

  const current = result?.query === query ? result : null;
  return {
    hits: current?.hits ?? null,
    loading: !!query && !current,
    failed: current?.failed ?? false,
  };
}
