"use client";

import { useId, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import {
  AI_TRACE_SHARING_DISCLOSURE,
  AI_TRACE_SHARING_LABEL,
  AI_TRACE_SHARING_PATH,
  useAiTraceSharing,
} from "@/lib/diagnostics/use-ai-trace-sharing";

function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

async function requestPreference(signal: AbortSignal, shareAiTraces?: boolean) {
  const response = await fetch(AI_TRACE_SHARING_PATH, {
    credentials: "same-origin",
    cache: "no-store",
    signal,
    ...(shareAiTraces === undefined ? {} : {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ shareAiTraces }),
    }),
  });
  if (!response.ok) throw new Error("AI trace sharing request failed.");
  return response.json();
}

export function AiTraceSharingSetting({ available }: { readonly available: boolean }) {
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const sharing = useAiTraceSharing(requestPreference, available && online);
  const id = useId();
  const status = available
    ? sharing.status
    : "Available with a signed-in account and database storage.";

  return (
    <div className="space-y-1 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <label htmlFor={id} className="text-sm">{AI_TRACE_SHARING_LABEL}</label>
          <p id={`${id}-description`} className="text-xs text-muted-foreground">
            {AI_TRACE_SHARING_DISCLOSURE}
          </p>
        </div>
        <input
          id={id}
          type="checkbox"
          className="mt-1 size-4 shrink-0 accent-foreground disabled:opacity-50"
          aria-describedby={`${id}-description ${id}-status`}
          checked={sharing.value}
          disabled={sharing.disabled}
          onChange={(event) => sharing.save(event.target.checked)}
        />
      </div>
      <p id={`${id}-status`} aria-live="polite" className="text-xs text-muted-foreground">{status}</p>
      {sharing.error && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-xs text-destructive">{sharing.error}</p>
          {online && (
            <Button type="button" variant="outline" size="sm" onClick={sharing.reload}>
              Reload setting
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
