"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2Icon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import {
  createHome,
  fetchHomes,
  type FinanceHomeListItem,
} from "@/components/finances/api";

/** Settings → Money → Homes list. */
export function HomesPanel() {
  const [homes, setHomes] = useState<FinanceHomeListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchHomes();
      setHomes(res.homes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load homes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await createHome({ name: name.trim() });
      setName("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create home.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <div className="flex flex-wrap gap-2">
        <input
          className="h-9 min-w-[12rem] flex-1 rounded-md border bg-background px-3 text-sm"
          placeholder="New home name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          type="button"
          disabled={busy || !name.trim()}
          onClick={() => void onCreate()}
        >
          {busy ? "Adding…" : "Add home"}
        </Button>
      </div>

      {loading && homes.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
          Loading homes…
        </div>
      ) : homes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No homes yet.</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {homes.map((h) => (
            <li key={h.id}>
              <Link
                href={`/settings/money/homes/${h.id}`}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/50"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium">
                    {h.name}
                    {h.isPrimary ? (
                      <span className="ml-2 text-xs text-muted-foreground">
                        Primary
                      </span>
                    ) : null}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {[h.locality || h.addressLabel, h.occupancy]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {h.monthlyPlanLabel}/mo
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
