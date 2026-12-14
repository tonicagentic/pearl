import { useCallback } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { invalidateFinanceQueries } from "./finance-invalidation";
import { isBankPending } from "./bank-progress";
import { fetchFinanceAccounts, syncFinancePlaidItem, type BankFeed } from "./finances-client";
import { queryKeys } from "./query-client";

// Read committed state first. Catch up a delayed webhook twice without
// requesting another bank refresh, or extending the original poll window.
const DELAYS = [3000, 5000, 10000, 20000, 30000];

export function useBankProgress(feeds: BankFeed[], offline: boolean) {
  const client = useQueryClient();
  const pending = feeds.filter(isBankPending).map(f => `${f.id}:${f.lastRefreshedAt}`).join(",");
  const latest = pending ? 0 : Math.max(0, ...feeds.map(f => Date.parse(f.lastSyncedAt ?? "") || 0));
  useFocusEffect(useCallback(() => {
    const recent = Math.abs(Date.now() - latest) < 70_000;
    if ((!pending && !recent) || offline) return;
    let disposed = false;
    let step = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      if (disposed || AppState.currentState !== "active") return;
      const previous = client.getQueryData<Awaited<ReturnType<typeof fetchFinanceAccounts>>>(queryKeys.financesAccounts);
      try {
        const next = await client.fetchQuery({
          queryKey: queryKeys.financesAccounts,
          queryFn: fetchFinanceAccounts,
          staleTime: 0,
          retry: false,
        });
        if (disposed || AppState.currentState !== "active") return;
        const waiting = next.feeds.filter(isBankPending);
        if (waiting.length && (step === 3 || step === DELAYS.length)) {
          await Promise.allSettled(waiting.map(f => syncFinancePlaidItem(f.id, false)));
          await invalidateFinanceQueries(client);
        } else if (previous !== client.getQueryData(queryKeys.financesAccounts) ||
                   (recent && (step === 2 || step === DELAYS.length))) {
          // Deferred classification may change categories without changing a balance.
          void invalidateFinanceQueries(client, true);
        }
        if (!waiting.length && !recent) return;
      } catch {
        // A missed check must not discard the last successful response.
      }
      schedule();
    };
    function schedule() {
      clearTimeout(timer);
      if (!disposed && AppState.currentState === "active" && step < DELAYS.length) {
        timer = setTimeout(() => { step++; void check(); }, DELAYS[step]);
      }
    }
    schedule();
    const sub = AppState.addEventListener("change", schedule);
    return () => {
      disposed = true;
      clearTimeout(timer);
      sub.remove();
    };
  }, [client, offline, pending, latest]));
}
