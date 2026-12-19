"use client";

import { useEffect, useState } from "react";

type DiagnosticsSettings = {
  readonly shareDiagnostics: boolean;
  readonly includeConversationContent: boolean;
  readonly privateDailyReview: boolean;
};

export default function DiagnosticsSettings() {
  const [settings, setSettings] = useState<DiagnosticsSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/diagnostics-settings", { cache: "no-store" });
        if (!res.ok) throw new Error("Could not load diagnostics settings.");
        const data = (await res.json()) as DiagnosticsSettings;
        if (!cancelled) setSettings(data);
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Could not load diagnostics settings.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const update = async (patch: Partial<DiagnosticsSettings>) => {
    if (!settings) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/diagnostics-settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error("Could not save diagnostics settings.");
      const next = (await res.json()) as DiagnosticsSettings;
      setSettings(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save diagnostics settings.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border bg-card p-4 text-sm">
      <header className="space-y-1">
        <h2 className="font-medium">Diagnostics sharing</h2>
        <p className="text-muted-foreground">
          Off by default. Turn this on only if you want to help improve pearl with usage diagnostics.
        </p>
      </header>
      {error ? <p className="text-destructive">{error}</p> : null}
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={Boolean(settings?.shareDiagnostics)}
          disabled={busy || settings == null}
          onChange={(event) => void update({ shareDiagnostics: event.target.checked })}
        />
        <span>Help improve pearl by sharing diagnostics metadata.</span>
      </label>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={Boolean(settings?.includeConversationContent)}
          disabled={busy || settings == null || !settings?.shareDiagnostics}
          onChange={(event) =>
            void update({ includeConversationContent: event.target.checked })
          }
        />
        <span>Include conversation content (stronger consent, off by default).</span>
      </label>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={Boolean(settings?.privateDailyReview)}
          disabled={busy || settings == null}
          onChange={(event) => void update({ privateDailyReview: event.target.checked })}
        />
        <span>Run private daily capability review from my own chats.</span>
      </label>
    </section>
  );
}
