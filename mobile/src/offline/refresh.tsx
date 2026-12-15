import { useEffect } from "react";
import { AppState } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useNetworkStatus } from "../network-status";
import { useOfflineSyncStatus } from "../offline-mutation-queue";
import { currentStore, getLocal, putLocal } from "./store";
import { syncWorkspace } from "./workspace";
import { syncHistory } from "./history";
import { syncSettings } from "./settings";
import { syncFinance } from "./finance";
import { syncFiles } from "./files";

const downloads = [syncWorkspace, syncHistory, syncFinance, syncFiles, syncSettings];

// Register all replay handlers at import time, even for screens never visited.
export function OfflineRefresh() {
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const { flushNow, setProgress } = useOfflineSyncStatus();
  useEffect(() => {
    const store = currentStore();
    if (!store || offline) return;
    let running: AbortController | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const refresh = async (jobs = downloads) => {
      if (running || currentStore() !== store) return;
      clearTimeout(retry);
      const controller = (running = new AbortController());
      const { signal } = controller;
      const active = () => !signal.aborted && currentStore() === store;
      const initial = !getLocal("sync:complete");
      let done = downloads.length - jobs.length;
      const report = () => {
        if (active() && initial)
          setProgress(`Saving for offline use · ${done} of ${downloads.length}`);
      };
      report();
      await flushNow();
      if (!active()) return;
      const results = await Promise.allSettled(
        jobs.map(async (job) => {
          await job(signal, client);
          done++;
          report();
        }),
      );
      if (!active()) return;
      running = undefined;
      const incomplete = jobs.filter((_, i) => results[i].status === "rejected");
      if (!incomplete.length) {
        putLocal("sync:complete", Date.now());
        setProgress(null);
      } else {
        setProgress("Some data hasn’t downloaded. Pearl will retry.");
        retry = setTimeout(() => void refresh(incomplete), 120_000);
      }
    };
    const stop = () => {
      clearTimeout(timer);
      clearTimeout(retry);
      running?.abort();
      running = undefined;
    };
    const timer = setTimeout(() => void refresh(), 500);
    const sub = AppState.addEventListener("change", (status) => {
      if (status === "active") void refresh();
      if (status === "background") stop();
    });
    return () => {
      sub.remove();
      stop();
    };
  }, [client, offline, flushNow, setProgress]);
  return null;
}
