"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import {
  AGENT_INTEGRATION_LABELS,
  type AgentIntegrationId,
} from "@/lib/custom-agents/integrations";
import { builtinSpecialistBySlug } from "@/lib/builtin-specialists/catalog";

type ConnectionStatusRow = {
  readonly id: string;
  readonly status: string;
  readonly accountLabel?: string;
};

function statusLabel(status: string | undefined): string {
  switch (status) {
    case "connected":
      return "Connected";
    case "not-connected":
    case "available":
      return "Not connected";
    case "unavailable":
      return "Unavailable";
    default:
      return "Unknown";
  }
}

export function SpecialistSettingsPanel({
  slug,
  label,
}: {
  readonly slug: string;
  readonly label: string;
}) {
  const specialist = builtinSpecialistBySlug(slug);
  const [connections, setConnections] = useState<
    readonly ConnectionStatusRow[] | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/connections/status", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Could not load connections (${response.status}).`);
        }
        const body = (await response.json()) as {
          connections?: readonly ConnectionStatusRow[];
        };
        if (!cancelled) setConnections(body.connections ?? []);
      })
      .catch((cause) => {
        if (cancelled) return;
        setError(
          cause instanceof Error ? cause.message : "Could not load connections.",
        );
        setConnections([]);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (!specialist) return null;

  const statusById = new Map(
    (connections ?? []).map((row) => [row.id, row] as const),
  );

  return (
    <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
      <div>
        <h2 className="text-sm font-semibold">About {label}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{specialist.about}</p>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Connections</h3>
        {specialist.connectionsNote ? (
          <p className="text-xs text-muted-foreground">
            {specialist.connectionsNote}
          </p>
        ) : null}
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : null}
        {connections === null ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : specialist.connections.length === 0 ? null : (
          <ul className="divide-y rounded-lg border">
            {specialist.connections.map((row) => {
              const status = statusById.get(row.id);
              const connected = status?.status === "connected";
              return (
                <li key={row.id}>
                  <Link
                    href={`/settings/plugins/${row.id}`}
                    className="flex items-start justify-between gap-3 px-3 py-3 hover:bg-muted/40"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium">
                        {AGENT_INTEGRATION_LABELS[row.id as AgentIntegrationId]}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {row.role === "required" ? "Needed · " : "Optional · "}
                        {row.why}
                      </div>
                      {status?.accountLabel ? (
                        <div className="text-xs text-muted-foreground">
                          {status.accountLabel}
                        </div>
                      ) : null}
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {connected
                        ? "Manage"
                        : statusLabel(status?.status)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
