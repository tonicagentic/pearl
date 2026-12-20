"use client";

import { useCallback, useEffect, useState } from "react";

import { GrantDetails } from "@/components/connections/grant-panel";
import { readResponseError } from "@/lib/connections/api-error";
import type { ConnectionGrantSummary } from "@/lib/connections/grant-types";
import {
  capabilitiesForConnection,
  type PluginCapabilities,
} from "@/lib/plugins/capabilities";

/**
 * Combined Google Calendar (Connect) + iCloud Calendar (CalDAV credentials)
 * panel for Plugins → Calendar / iCloud Calendar.
 */
export function CalendarAccountsPanel() {
  return (
    <div className="flex flex-col gap-4">
      <AppleCalendarSyncBlock />
      <GoogleCalendarBlock />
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

function GoogleCalendarBlock() {
  const [grant, setGrant] = useState<ConnectionGrantSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = loading || connecting || disconnecting;
  const capabilities = capabilitiesForConnection("calendar");
  const connected = grant?.status === "connected";
  const state = grant?.status;

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/connections/grants", {
        cache: "no-store",
        signal,
      });
      if (!response.ok) {
        throw new Error(`Could not load grant (${response.status}).`);
      }
      const data = (await response.json()) as {
        grants: ConnectionGrantSummary[];
      };
      if (!signal?.aborted) {
        setGrant(data.grants.find((item) => item.id === "calendar") ?? null);
      }
    } catch (cause) {
      if (!signal?.aborted) {
        setError(
          cause instanceof Error ? cause.message : "Could not load grant.",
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

  const authorize = async () => {
    if (busy) return;
    setConnecting(true);
    setError(null);
    try {
      const response = await fetch("/api/connections/authorize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "calendar" }),
      });
      if (!response.ok) {
        throw new Error(
          await readResponseError(response, "Could not start authorization"),
        );
      }
      const data = (await response.json()) as { url: string };
      const url = new URL(data.url);
      if (url.protocol !== "https:" || url.username || url.password) {
        throw new Error("Unsafe authorization URL.");
      }
      window.location.assign(url.href);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not start authorization.",
      );
      setConnecting(false);
    }
  };

  const disconnect = async () => {
    if (busy) return;
    setDisconnecting(true);
    setError(null);
    try {
      const response = await fetch("/api/connections/revoke", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "calendar" }),
      });
      if (!response.ok) {
        throw new Error(`Could not disconnect (${response.status}).`);
      }
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not disconnect.",
      );
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <h2 className="font-medium">Google Calendar</h2>
      {loading && !grant ? (
        <p className="text-sm text-muted-foreground">Checking grant…</p>
      ) : null}
      {grant ? <GrantDetails grant={grant} /> : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {connected ? (
          <button
            type="button"
            disabled={busy}
            className="min-h-11 rounded-lg bg-foreground px-4 text-sm text-background disabled:opacity-50"
            onClick={() => void authorize()}
          >
            {connecting ? "Opening…" : "Update"}
          </button>
        ) : null}
        {state !== "connected" && state !== "unavailable" ? (
          <button
            type="button"
            disabled={busy}
            className="min-h-11 rounded-lg bg-foreground px-4 text-sm text-background disabled:opacity-50"
            onClick={() => void authorize()}
          >
            {connecting ? "Connecting…" : "Connect"}
          </button>
        ) : null}
        {state === "connected" || state === "unknown" ? (
          <button
            type="button"
            disabled={busy}
            className="min-h-11 rounded-lg border px-4 text-sm text-destructive hover:bg-muted disabled:opacity-50"
            onClick={() => void disconnect()}
          >
            {disconnecting ? "Disconnecting…" : "Disconnect"}
          </button>
        ) : null}
        <button
          type="button"
          disabled={busy || state === "unavailable"}
          className="min-h-11 rounded-lg border px-3 text-sm hover:bg-muted disabled:opacity-50"
          onClick={() => void load()}
        >
          {loading ? "Checking…" : "Refresh"}
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        Authorization is stored by Vercel Connect for your signed-in account.
        Pearl never stores Google tokens in this browser.
      </p>
      {capabilities ? (
        <CapabilitiesCard
          capabilities={capabilities}
          heading={
            connected
              ? "What Pearl can do with Google Calendar"
              : "What Pearl can do after you connect Google Calendar"
          }
        />
      ) : null}
    </div>
  );
}

function CapabilitiesCard({
  capabilities,
  heading,
}: {
  readonly capabilities: PluginCapabilities;
  readonly heading: string;
}) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <h2 className="font-medium">{heading}</h2>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
        {capabilities.canDo.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {capabilities.needsApproval.length > 0 ? (
        <>
          <h3 className="mt-4 text-sm font-medium text-foreground">
            Needs your approval
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            {capabilities.needsApproval.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
