"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";

export type BusinessHubListItem = {
  readonly id: string;
  readonly name: string;
  readonly taxClass: string;
  readonly formationState: string | null;
  readonly checklistPercent: number;
  readonly memberCount: number;
  readonly nextObligationDue: string | null;
};

export function BusinessesHub({
  initialHubs,
}: {
  readonly initialHubs: readonly BusinessHubListItem[];
}) {
  const [hubs, setHubs] = useState<readonly BusinessHubListItem[]>(initialHubs);
  const [name, setName] = useState("");
  const [taxClass, setTaxClass] = useState("disregarded");
  const [formationState, setFormationState] = useState("CO");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/businesses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          taxClass,
          formationState: formationState.trim().toUpperCase(),
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        hubs?: BusinessHubListItem[];
      } | null;
      if (!response.ok) {
        throw new Error(payload?.error ?? `Request failed (${response.status})`);
      }
      setHubs(payload?.hubs ?? []);
      setName("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create business hub.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-lg border bg-card p-3">
        <h2 className="text-sm font-medium">Create business hub</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Start with the primary legal entity (for example, your home-state LLC).
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-4">
          <input
            className="h-9 rounded-md border bg-background px-3 text-sm sm:col-span-2"
            placeholder="Colorado Holdings LLC"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <select
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={taxClass}
            onChange={(event) => setTaxClass(event.target.value)}
          >
            <option value="disregarded">Disregarded LLC</option>
            <option value="partnership">Partnership</option>
            <option value="s_corp">S corporation</option>
            <option value="c_corp">C corporation</option>
            <option value="individual">Individual</option>
          </select>
          <input
            className="h-9 rounded-md border bg-background px-3 text-sm"
            maxLength={2}
            placeholder="CO"
            value={formationState}
            onChange={(event) => setFormationState(event.target.value)}
          />
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Button type="button" disabled={busy || !name.trim()} onClick={() => void onCreate()}>
            {busy ? "Creating…" : "Create hub"}
          </Button>
          {error ? <span className="text-xs text-destructive">{error}</span> : null}
        </div>
      </div>

      {hubs.length === 0 ? (
        <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
          No businesses yet. Create one to start tracking setup and compliance.
        </p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-lg border bg-card">
          {hubs.map((hub) => (
            <li key={hub.id}>
              <Link
                href={`/businesses/${hub.id}`}
                className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-muted/40"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{hub.name}</div>
                  <div className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
                    <span>{hub.taxClass}</span>
                    {hub.formationState ? <span>{hub.formationState}</span> : null}
                    <span>{hub.memberCount} related</span>
                    <span>{hub.checklistPercent}% setup done</span>
                  </div>
                </div>
                <div className="shrink-0 text-[11px] text-muted-foreground">
                  {hub.nextObligationDue ? `Next due ${hub.nextObligationDue}` : "No upcoming due"}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
