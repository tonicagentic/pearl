import { useCallback } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { PLAID_IMPORT_LEASE_SECONDS } from "../../lib/finance/plaid-freshness";
import { invalidateFinanceQueries } from "./finance-invalidation";
import { isBankPending } from "./bank-progress";
import { fetchFinanceAccounts, syncFinancePlaidItem, type BankFeed } from "./finances-client";
import { queryKeys } from "./query-client";

// The short window covers bank delays and deferred classification.
const DELAYS = [3000, 5000, 10000, 20000, 30000];
const LATE_READ_BACKOFF = 30_000;
// Read-only follow-ups while a bank is still preparing its history.
const SLOW_DELAYS = [60_000, 90_000, 120_000, 180_000];

const isImporting = (feed: BankFeed) => feed.status === "importing" || feed.status === "syncing";
function reclaimAt(feed: BankFeed) {
  const updated = Date.parse(feed.updatedAt);
  // Give the server's strict expiry comparison a little room. The server
  // still decides whether the lease can be reclaimed.
  return Number.isFinite(updated) ? updated + (PLAID_IMPORT_LEASE_SECONDS + 1) * 1000 : Infinity;
}

export function useBankProgress(feeds: BankFeed[], offline: boolean) {
  const client = useQueryClient();
  const pending = feeds.filter(isBankPending).map(f => `${f.id}:${f.lastRefreshedAt}:${isImporting(f)}`).join(",");
  const latest = pending ? 0 : Math.max(0, ...feeds.map(f => Date.parse(f.lastSyncedAt ?? "") || 0));
  useFocusEffect(useCallback(() => {
    const recent = Math.abs(Date.now() - latest) < 70_000;
    if ((!pending && !recent) || offline) return;
    let disposed = false;
    let checking = false;
    let step = 0;
    let slowStep = 0;
    let lateReadFailures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempted = new Set<string>();
    const active = () => !disposed && AppState.currentState === "active";
    const accounts = () =>
      client.getQueryData<Awaited<ReturnType<typeof fetchFinanceAccounts>>>(queryKeys.financesAccounts);

    async function check(quick: boolean, slow = false) {
      if (!active()) return;
      checking = true;
      if (quick) step++;
      if (slow) slowStep++;
      const previous = accounts();
      try {
        const next = await client.fetchQuery({
          queryKey: queryKeys.financesAccounts,
          queryFn: fetchFinanceAccounts,
          staleTime: 0,
          retry: false,
        });
        if (!active()) return;
        lateReadFailures = 0;
        const waiting = next.feeds.filter(isBankPending);
        const now = Date.now();
        const catchUp = waiting.filter(f => isImporting(f)
          ? !attempted.has(f.id) && reclaimAt(f) <= now
          : quick && (step === 3 || step === DELAYS.length));
        if (catchUp.length) {
          for (const feed of catchUp) if (isImporting(feed)) attempted.add(feed.id);
          await Promise.allSettled(catchUp.map(f => syncFinancePlaidItem(f.id, false)));
          await invalidateFinanceQueries(client);
        } else if (previous !== accounts() || (recent && quick && (step === 2 || step === DELAYS.length))) {
          // Deferred classification may change categories without changing a balance.
          void invalidateFinanceQueries(client, true);
        }
        if (!waiting.length && !recent) step = DELAYS.length;
      } catch {
        // Keep the last good data and allow one backed-off retry of the late read.
        if (!quick && !slow) lateReadFailures++;
      } finally {
        checking = false;
        schedule();
      }
    }

    function schedule() {
      clearTimeout(timer);
      if (!active() || checking) return;
      if (step < DELAYS.length) {
        timer = setTimeout(() => void check(true), DELAYS[step]);
        return;
      }
      if (lateReadFailures >= 2) return;
      const next = Math.min(Infinity, ...(accounts()?.feeds ?? [])
        .filter(f => isImporting(f) && !attempted.has(f.id)).map(reclaimAt));
      const waiting = (accounts()?.feeds ?? []).some(f => isBankPending(f) && !isImporting(f));
      const slowDelay = waiting && slowStep < SLOW_DELAYS.length ? SLOW_DELAYS[slowStep] : Infinity;
      const leaseDelay = Number.isFinite(next) ? Math.max(next - Date.now(), lateReadFailures ? LATE_READ_BACKOFF : 0) : Infinity;
      if (slowDelay < leaseDelay) {
        timer = setTimeout(() => void check(false, true), slowDelay);
      } else if (Number.isFinite(leaseDelay)) {
        timer = setTimeout(() => void check(false), leaseDelay);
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
