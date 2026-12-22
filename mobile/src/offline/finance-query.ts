import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useQuery, type InfiniteData, type QueryClient, type UseQueryOptions } from "@tanstack/react-query";
import { patchRegisterRows } from "@/lib/finance/transaction-edit";
import type { FinancesTransaction, FinancesTransactionsPayload } from "../finances-client";
import { useNetworkStatus } from "../network-status";
import { subscribeLocal } from "./store";
import { financeReady, financeStamp, localFinanceQuery, localTransactions } from "./finance";

export function useFinanceState() {
  const { offline } = useNetworkStatus();
  const stamp = useSyncExternalStore(subscribeLocal, financeStamp, financeStamp);
  const pending = !stamp.endsWith("/");
  const ready = financeReady();
  return { ready, pending, offline, stamp, preferLocal: ready && (offline || pending) };
}

/** Never write a projected result back over the last confirmed snapshot. */
export function useFinanceQuery<T>(options: UseQueryOptions<T>) {
  const { offline, stamp, preferLocal } = useFinanceState();
  const query = useQuery({ ...options, enabled: offline ? false : options.enabled });
  const key = JSON.stringify(options.queryKey);
  const local = useMemo(() => {
    if (!stamp || !preferLocal) return;
    return localFinanceQuery(JSON.parse(key)) as T | undefined;
  }, [stamp, key, preferLocal]);
  if (local === undefined) return query;
  return { ...query, data: local, isLoading: false, isPending: false, isError: false, error: null };
}

export function useFinanceRegister(params: string, remote?: {
  dataUpdatedAt: number;
  refetch: (options: { cancelRefetch: boolean }) => Promise<unknown>;
}) {
  const { preferLocal, stamp } = useFinanceState();
  // A receipt can arrive before the replacement pages. Don't flash the old
  // classification (or allow a review of it) when the last queue entry clears.
  const [baseline, setBaseline] = useState<{ key: string; time: number } | null>(null);
  const time = remote?.dataUpdatedAt;
  const refetch = remote?.refetch;
  const waiting = baseline?.key === params && baseline.time === time;
  if (!waiting) {
    if (preferLocal && time !== undefined) setBaseline({ key: params, time });
    else if (baseline) setBaseline(null);
  }
  useEffect(() => {
    if (!preferLocal && waiting && refetch) void refetch({ cancelRefetch: false });
  }, [preferLocal, refetch, waiting]);
  return useMemo(() => stamp && (preferLocal || waiting) ? localTransactions(new URLSearchParams(params), true) : undefined,
    [params, preferLocal, stamp, waiting]);
}

/** Overview caches one page and the register caches many. Filters differ for
 * each cache, so a single unfiltered setQueriesData patch is not sufficient. */
export function patchFinanceRegisters(client: QueryClient, item: FinancesTransaction) {
  type Page = FinancesTransactionsPayload;
  for (const [key, data] of client.getQueriesData<Page | InfiniteData<Page>>({
    queryKey: ["finances-transactions"],
  })) {
    if (!data || typeof key[1] !== "string") continue;
    const params = new URLSearchParams(key[1]);
    const patch = (page: Page) => {
      const items = patchRegisterRows(page.items, item, params);
      return items === page.items ? page : { ...page, items };
    };
    if ("items" in data) {
      const next = patch(data);
      if (next !== data) client.setQueryData(key, next);
    } else {
      const pages = data.pages.map(patch);
      if (pages.some((page, index) => page !== data.pages[index])) {
        client.setQueryData(key, { ...data, pages });
      }
    }
  }
}
