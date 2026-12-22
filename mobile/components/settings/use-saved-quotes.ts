import { useQuery } from "@tanstack/react-query";

import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";
import { listQuotes } from "@/src/quotes-client";

export function useSavedQuotes() {
  return useQuery({
    queryKey: queryKeys.quotes,
    queryFn: ({ signal }) => listQuotes(null, signal),
    // Let listQuotes read the account's local records even on a cold offline start.
    networkMode: "offlineFirst",
    staleTime: DOMAIN_LIST_STALE_MS,
  });
}
