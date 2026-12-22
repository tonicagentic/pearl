"use client";

import { useCallback, useEffect, useState } from "react";

import { readResponseError } from "@/lib/connections/api-error";
import type {
  ConnectionId,
  GoogleWorkspaceConnectionId,
} from "@/lib/connections/catalog";
import type { GoogleAccountSummary } from "@/lib/google/accounts";
import {
  capabilitiesForConnection,
  type PluginCapabilities,
} from "@/lib/plugins/capabilities";

function displayName(account: GoogleAccountSummary): string {
  if (account.nickname?.trim()) {
    return account.emailLabel
      ? `${account.nickname.trim()} · ${account.emailLabel}`
      : account.nickname.trim();
  }
  return account.emailLabel ?? "Google account";
}

function statusLabel(status: GoogleAccountSummary["status"]): string {
  if (status === "connected") return "Connected";
  if (status === "legacy") return "Reconnect to unify";
  if (status === "not-connected") return "Not connected";
  if (status === "unavailable") return "Unavailable";
  return "Unable to verify";
}

const PRODUCT_LABELS: Record<GoogleWorkspaceConnectionId, string> = {
  gmail: "Gmail",
  calendar: "Calendar",
  drive: "Drive",
  docs: "Docs",
  slides: "Slides",
  sheets: "Sheets",
  "google-contacts": "Contacts",
};

export function GoogleAccountsPanel({
  connectionId,
}: {
  readonly connectionId: ConnectionId;
}) {
  const [accounts, setAccounts] = useState<readonly GoogleAccountSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | "add" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const capabilities = capabilitiesForConnection(connectionId);
  const busy = loading || busyId !== null;
  const connectedCount = accounts.filter(
    (account) => account.status === "connected" || account.status === "legacy",
  ).length;

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/google-accounts", {
        cache: "no-store",
        signal,
      });
      if (!response.ok) {
        throw new Error(`Could not load Google accounts (${response.status}).`);
      }
      const data = (await response.json()) as {
        accounts: GoogleAccountSummary[];
      };
      if (!signal?.aborted) setAccounts(data.accounts);
    } catch (cause) {
      if (!signal?.aborted) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load Google accounts.",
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

  const authorize = async (accountId?: string) => {
    if (busy) return;
    setBusyId(accountId ?? "add");
    setError(null);
    try {
      const response = await fetch("/api/google-accounts/authorize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(accountId ? { accountId } : {}),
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
      setBusyId(null);
    }
  };

  const disconnect = async (accountId: string) => {
    if (busy) return;
    setBusyId(accountId);
    setError(null);
    try {
      const response = await fetch("/api/google-accounts/revoke", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accountId }),
      });
      if (!response.ok) {
        throw new Error(
          await readResponseError(response, "Could not disconnect"),
        );
      }
      const data = (await response.json()) as {
        accounts: GoogleAccountSummary[];
      };
      setAccounts(data.accounts);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not disconnect.",
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-medium">Google accounts</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {connectedCount === 0
                ? "None connected"
                : `${connectedCount} connected`}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            className="min-h-11 shrink-0 rounded-lg border px-3 text-sm hover:bg-muted disabled:opacity-50"
            onClick={() => void load()}
          >
            {loading ? "Checking…" : "Refresh"}
          </button>
        </div>

        {loading && accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">Loading accounts…</p>
        ) : null}
        {accounts.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {accounts.map((account) => (
              <li
                key={account.id}
                className="rounded-xl border bg-background p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {displayName(account)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {statusLabel(account.status)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {account.detail}
                    </p>
                    {account.legacyConnectionIds.length > 0 ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Current access:{" "}
                        {account.legacyConnectionIds
                          .map((id) => PRODUCT_LABELS[id])
                          .join(", ")}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {account.status !== "unavailable" ? (
                      <button
                        type="button"
                        disabled={busy}
                        className="min-h-10 rounded-lg bg-foreground px-3 text-sm text-background disabled:opacity-50"
                        onClick={() => void authorize(account.id)}
                      >
                        {busyId === account.id
                          ? "Opening…"
                          : account.status === "connected"
                            ? "Update"
                            : "Connect once"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy}
                      className="min-h-10 rounded-lg border px-3 text-sm text-destructive hover:bg-muted disabled:opacity-50"
                      onClick={() => void disconnect(account.id)}
                    >
                      {busyId === account.id ? "…" : "Disconnect"}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          disabled={busy}
          className="min-h-11 self-start rounded-lg bg-foreground px-4 text-sm text-background disabled:opacity-50"
          onClick={() => void authorize()}
        >
          {busyId === "add" ? "Opening…" : "Add Google account"}
        </button>
        <p className="text-xs text-muted-foreground">
          Connect each Google account once for Gmail, Calendar, Drive, Docs,
          Sheets, Slides, and Contacts. Google Cloud remains separate. Tokens
          stay in Vercel Connect and are never stored in this browser.
        </p>
      </div>

      {capabilities ? (
        <CapabilitiesCard
          capabilities={capabilities}
          heading={
            connectedCount > 0
              ? "What Pearl can do"
              : "What Pearl can do after you connect"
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
