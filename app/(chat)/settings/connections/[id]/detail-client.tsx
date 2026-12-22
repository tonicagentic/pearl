"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarAccountsPanel } from "@/components/connections/calendar-accounts-panel";
import { GoogleAccountsPanel } from "@/components/connections/google-accounts-panel";
import { PluginLogo } from "@/components/connections/plugin-logo";
import { GrantDetails } from "@/components/connections/grant-panel";
import { readResponseError } from "@/lib/connections/api-error";
import {
  isGoogleWorkspaceConnectionId,
  type ConnectionId,
} from "@/lib/connections/catalog";
import {
  isVaultProviderId,
  VAULT_PROVIDER_SPECS,
  type VaultCredentialStatus,
  type VaultProviderId,
} from "@/lib/connections/credential-providers";
import type { ConnectionGrantSummary } from "@/lib/connections/grant-types";
import {
  capabilitiesForConnection,
  capabilitiesForPlugin,
  type PluginCapabilities,
} from "@/lib/plugins/capabilities";
import {
  isConnectablePlugin,
  isCredentialPlugin,
  type PluginMarkId,
  type ResolvedPlugin,
} from "@/lib/plugins/catalog";

export function PluginDetailClient({
  plugin,
}: {
  readonly plugin: ResolvedPlugin;
}) {
  const pluginCapabilities = capabilitiesForPlugin(plugin.id);
  const showCalendarPanel =
    (isConnectablePlugin(plugin) && plugin.connectionId === "calendar") ||
    (isCredentialPlugin(plugin) && plugin.id === "icloud-calendar");

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm">
        <Link
          href="/settings/connections"
          className="text-muted-foreground hover:text-foreground"
        >
          ← Plugins
        </Link>
      </p>

      <header className="flex items-start gap-4">
        <PluginLogo id={plugin.id as PluginMarkId} className="size-14 rounded-[14px]" />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold">{plugin.label}</h1>
          <p className="text-sm text-muted-foreground">{plugin.detail}</p>
        </div>
      </header>

      <p className="max-w-2xl text-sm leading-relaxed text-foreground">
        {plugin.description}
      </p>

      {showCalendarPanel ? (
        <CalendarAccountsPanel />
      ) : isConnectablePlugin(plugin) ? (
        isGoogleWorkspaceConnectionId(plugin.connectionId) ? (
          <GoogleAccountsPanel connectionId={plugin.connectionId} />
        ) : (
          <ConnectionPanel connectionId={plugin.connectionId} />
        )
      ) : isCredentialPlugin(plugin) && plugin.id === "apple-reminders" ? (
        <>
          <StatusCard
            title="Apple Reminders Sync"
            body="Enable Apple Reminders sync in the Pearl iOS app under Settings → Connections → Apple Reminders so Pearl can check and manage your lists."
          />
          {pluginCapabilities ? (
            <CapabilitiesCard
              capabilities={pluginCapabilities}
              heading="What Pearl can do"
            />
          ) : null}
        </>
      ) : isCredentialPlugin(plugin) && plugin.id === "icloud-contacts" ? (
        <>
          <StatusCard
            title="Apple Contacts Sync"
            body="Enable Apple Contacts sync in the Pearl iOS app under Settings → Connections → Apple Contacts to search your iCloud and on-device contacts."
          />
          {pluginCapabilities ? (
            <CapabilitiesCard
              capabilities={pluginCapabilities}
              heading="What Pearl can do"
            />
          ) : null}
        </>
      ) : isCredentialPlugin(plugin) && isVaultProviderId(plugin.id) ? (
        <CredentialPanel providerId={plugin.id} pluginLabel={plugin.label} />
      ) : plugin.kind === "builtin" ? (
        <>
          <StatusCard
            title="Enabled"
            body="This capability ships with Pearl and does not need a separate account connection."
          />
          {pluginCapabilities ? (
            <CapabilitiesCard
              capabilities={pluginCapabilities}
              heading="What Pearl can do"
            />
          ) : null}
        </>
      ) : (
        <StatusCard
          title="Coming soon"
          body="This plugin is listed for the catalog preview. Connect will appear here when the connector ships."
        />
      )}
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

function StatusCard({
  title,
  body,
}: {
  readonly title: string;
  readonly body: string;
}) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <h2 className="font-medium">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{body}</p>
    </div>
  );
}

function ConnectionPanel({
  connectionId,
}: {
  readonly connectionId: ConnectionId;
}) {
  const [grant, setGrant] = useState<ConnectionGrantSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const busy = loading || connecting || disconnecting;
  const capabilities = capabilitiesForConnection(connectionId);
  const connected = grant?.status === "connected";
  const state = grant?.status;

  const load = useCallback(
    async (signal?: AbortSignal) => {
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
          setGrant(
            data.grants.find((item) => item.id === connectionId) ?? null,
          );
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
    },
    [connectionId],
  );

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
        body: JSON.stringify({ id: connectionId }),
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
      await load();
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
        body: JSON.stringify({ id: connectionId }),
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
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <h2 className="font-medium">Grant</h2>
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
          Update reopens the provider consent screen without disconnecting
          first. Pearl never stores provider tokens in this browser.
        </p>
      </div>

      {capabilities ? (
        <CapabilitiesCard
          capabilities={capabilities}
          heading={
            connected
              ? "What Pearl can do"
              : "What Pearl can do after you connect"
          }
        />
      ) : null}
    </div>
  );
}

function CredentialPanel({
  providerId,
  pluginLabel,
}: {
  readonly providerId: VaultProviderId;
  readonly pluginLabel: string;
}) {
  const spec = VAULT_PROVIDER_SPECS[providerId];
  const capabilities = capabilitiesForPlugin(providerId);
  const [status, setStatus] = useState<VaultCredentialStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [values, setValues] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/connections/credentials", {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`Could not load status (${res.status}).`);
      const data = (await res.json()) as {
        credentials: readonly VaultCredentialStatus[];
      };
      setStatus(
        data.credentials.find((c) => c.providerId === providerId) ?? null,
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load connection.",
      );
    } finally {
      setLoading(false);
    }
  }, [providerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const connected = status?.status === "connected";
  const unavailable = status?.status === "unavailable";
  const busy = loading || saving || disconnecting;
  const showForm = !unavailable && (!connected || editing);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/connections/credentials", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ providerId, fields: values }),
      });
      const data = (await res.json().catch(() => null)) as {
        credential?: VaultCredentialStatus;
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error || `Could not save (${res.status}).`);
      }
      if (data?.credential) setStatus(data.credential);
      setValues({});
      setEditing(false);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save credentials.",
      );
    } finally {
      setSaving(false);
    }
  };

  const disconnect = async () => {
    if (busy) return;
    setDisconnecting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/connections/credentials?providerId=${encodeURIComponent(providerId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error(`Could not disconnect (${res.status}).`);
      setEditing(false);
      setValues({});
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not disconnect.");
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 rounded-2xl border bg-card p-5">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-medium">Connection</h2>
          <span className="text-sm text-muted-foreground">
            {loading && !status
              ? "Checking…"
              : connected
                ? status?.accountLabel || "Connected"
                : unavailable
                  ? "Unavailable"
                  : "Not connected"}
          </span>
        </div>

        <p className="text-sm text-muted-foreground">
          {spec.helpText}{" "}
          {spec.docsUrl ? (
            <a
              href={spec.docsUrl}
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-foreground"
            >
              Open {pluginLabel} →
            </a>
          ) : null}
        </p>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        {showForm ? (
          <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3">
            {spec.fields.map((field) => (
              <label key={field.key} className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium">{field.label}</span>
                {field.multiline ? (
                  <textarea
                    rows={4}
                    required={!field.optional}
                    placeholder={field.placeholder}
                    value={values[field.key] ?? ""}
                    onChange={(e) =>
                      setValues((prev) => ({
                        ...prev,
                        [field.key]: e.target.value,
                      }))
                    }
                    className="rounded-lg border bg-background px-3 py-2 font-mono text-xs"
                  />
                ) : (
                  <input
                    type={field.secret ? "password" : "text"}
                    required={!field.optional}
                    placeholder={field.placeholder}
                    value={values[field.key] ?? ""}
                    onChange={(e) =>
                      setValues((prev) => ({
                        ...prev,
                        [field.key]: e.target.value,
                      }))
                    }
                    className="min-h-10 rounded-lg border bg-background px-3 text-sm"
                  />
                )}
              </label>
            ))}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="submit"
                disabled={busy}
                className="min-h-11 rounded-lg bg-foreground px-4 text-sm text-background disabled:opacity-50"
              >
                {saving
                  ? "Verifying…"
                  : connected
                    ? "Save new credentials"
                    : `Connect ${pluginLabel}`}
              </button>
              {connected ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEditing(false);
                    setValues({});
                  }}
                  className="min-h-11 rounded-lg border px-4 text-sm hover:bg-muted"
                >
                  Cancel
                </button>
              ) : null}
            </div>
          </form>
        ) : connected ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditing(true)}
              className="min-h-11 rounded-lg bg-foreground px-4 text-sm text-background disabled:opacity-50"
            >
              Update credentials
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void disconnect()}
              className="min-h-11 rounded-lg border px-4 text-sm text-destructive hover:bg-muted disabled:opacity-50"
            >
              {disconnecting ? "Disconnecting…" : "Disconnect"}
            </button>
          </div>
        ) : null}

        <p className="text-xs text-muted-foreground">
          Credentials are verified with the provider and encrypted at rest
          (AES-256-GCM). Pearl never displays saved secrets again.
        </p>
      </div>

      {capabilities ? (
        <CapabilitiesCard
          capabilities={capabilities}
          heading={
            connected
              ? "What Pearl can do"
              : "What Pearl can do after you connect"
          }
        />
      ) : null}
    </div>
  );
}
