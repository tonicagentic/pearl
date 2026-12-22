"use client";

import { useCallback, useEffect, useState } from "react";

import { GoogleAccountsPanel } from "@/components/connections/google-accounts-panel";

/**
 * Combined Google Calendar (Connect) + iCloud Calendar (CalDAV credentials)
 * panel for Plugins → Calendar / iCloud Calendar.
 */
export function CalendarAccountsPanel() {
  return (
    <div className="flex flex-col gap-4">
      <AppleCalendarSyncBlock />
      <GoogleAccountsPanel connectionId="calendar" />
    </div>
  );
}
type AppleSyncCalendarStatus = {
  readonly kind: "calendar";
  readonly enabled: boolean;
  readonly lastSyncedAt: string | null;
  readonly lastSyncedDevice: {
    readonly deviceId: string | null;
    readonly deviceName: string | null;
  };
  readonly selectedSourceIds: readonly string[];
  readonly itemCount: number;
};

function formatSyncedAt(iso: string | null): string {
  if (!iso) return "Never";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "Recently";
  return at.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function deviceLabel(status: AppleSyncCalendarStatus | null): string {
  const deviceName = status?.lastSyncedDevice.deviceName?.trim() || null;
  const deviceId = status?.lastSyncedDevice.deviceId?.trim() || null;
  if (!deviceName && !deviceId) return "Unknown";
  if (!deviceId) return deviceName!;
  const short = deviceId.slice(-6);
  return `${deviceName ?? "iOS device"} · ${short}`;
}

function AppleCalendarSyncBlock() {
  const [status, setStatus] = useState<AppleSyncCalendarStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = loading || disconnecting;

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/apple-sync/status", {
        cache: "no-store",
        signal,
      });
      if (!response.ok) {
        throw new Error(`Could not load Apple Calendar sync (${response.status}).`);
      }
      const data = (await response.json()) as {
        sources: {
          calendar?: AppleSyncCalendarStatus;
        };
      };
      if (!signal?.aborted) {
        setStatus(data.sources.calendar ?? null);
      }
    } catch (cause) {
      if (!signal?.aborted) {
        setError(
          cause instanceof Error ? cause.message : "Could not load Apple Calendar sync.",
        );
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const disconnect = async () => {
    if (busy) return;
    setDisconnecting(true);
    setError(null);
    try {
      const response = await fetch("/api/apple-sync/calendar", {
        method: "DELETE",
      });
      if (!response.ok) {
        throw new Error(`Could not disconnect Apple Calendar sync (${response.status}).`);
      }
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not disconnect Apple Calendar sync.",
      );
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <h2 className="font-medium">Apple Calendar (iOS sync)</h2>
      {loading && !status ? (
        <p className="text-sm text-muted-foreground">Checking sync status…</p>
      ) : null}
      <dl className="grid grid-cols-1 gap-2 text-sm text-muted-foreground">
        <div className="flex items-center justify-between gap-3">
          <dt>Status</dt>
          <dd className="text-foreground">
            {status?.enabled
              ? `Synced (${status.itemCount} event${status.itemCount === 1 ? "" : "s"})`
              : "Not enabled"}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt>Last synced</dt>
          <dd className="text-foreground">{formatSyncedAt(status?.lastSyncedAt ?? null)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt>Synced from</dt>
          <dd className="text-foreground">{deviceLabel(status)}</dd>
        </div>
      </dl>
      <ol className="list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
        <li>Open Pearl on your iPhone and go to Settings → Calendar.</li>
        <li>Tap Enable Apple Calendar and allow iOS calendar permission.</li>
        <li>Choose calendars to include, then tap Sync now.</li>
      </ol>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          className="min-h-11 rounded-lg border px-3 text-sm hover:bg-muted disabled:opacity-50"
          onClick={() => void load()}
        >
          {loading ? "Checking…" : "Refresh"}
        </button>
        {status?.enabled ? (
          <button
            type="button"
            disabled={busy}
            className="min-h-11 rounded-lg border px-4 text-sm text-destructive hover:bg-muted disabled:opacity-50"
            onClick={() => void disconnect()}
          >
            {disconnecting ? "Disconnecting…" : "Disconnect sync"}
          </button>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        Apple Calendar events are synced from your iPhone to Pearl so eve can read them
        and queue new event requests for your next device sync.
      </p>
    </div>
  );
}
