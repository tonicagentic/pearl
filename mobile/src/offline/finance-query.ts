import { useMemo, useSyncExternalStore } from "react";
import { useQuery, type UseQueryOptions } from "@tanstack/react-query";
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

export function useFinanceRegister(params: string) {
  const { preferLocal, stamp } = useFinanceState();
  return useMemo(() => stamp && preferLocal ? localTransactions(new URLSearchParams(params), true) : undefined,
    [params, preferLocal, stamp]);
}
