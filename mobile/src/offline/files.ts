import type { QueryClient } from "@tanstack/react-query";
import { artifactBytes, fetchArtifactText, isTextArtifact, listArtifacts } from "../artifacts-client";
import "../chat-files";
import { listQuotes, publishQuotes } from "../quotes-client";
import { hasPendingAction } from "./actions";
import { fileInfo } from "./file-cache";
import { currentStore } from "./store";

/** Refresh text automatically, but never sweep all media into the download cache. */
export async function syncFiles(signal: AbortSignal, client: QueryClient): Promise<void> {
  const store = currentStore();
  const active = () => store && currentStore() === store && !signal.aborted;
  if (!active()) return;
  const failures: unknown[] = [];
  const jobs: (() => Promise<void>)[] = [
    async () => {
      const rows = await listQuotes(null, signal);
      if (active()) publishQuotes(client, rows);
    },
    async () => {
      const library = await listArtifacts({ signal });
      if (!active()) return;
      client.setQueryData(["library"], library);
      for (const { pathname, basename } of library.artifacts) {
        const entity = `artifact:${pathname}`;
        const text = isTextArtifact(basename);
        const info = fileInfo(entity);
        if (!text && !info?.pinned) continue;
        jobs.push(async () => {
          if (hasPendingAction(entity)) return;
          if (text) await fetchArtifactText(pathname, signal);
          else if (fileInfo(entity)?.pinned) await artifactBytes(pathname, signal);
        });
      }
    },
  ];
  async function worker() {
    while (active()) {
      const job = jobs.shift();
      if (!job) break;
      try {
        await job();
      } catch (error) {
        failures.push(error);
      }
    }
  }
  await Promise.all([worker(), worker()]);
  if (active() && failures.length) throw failures[0];
}
