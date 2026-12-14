"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2Icon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import {
  createVehicle,
  fetchVehicles,
  type FinanceVehicleListItem,
} from "@/components/finances/api";

/** Settings → Money → Vehicles list. */
export function VehiclesPanel() {
  const [vehicles, setVehicles] = useState<FinanceVehicleListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchVehicles();
      setVehicles(res.vehicles);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load vehicles.");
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
      await createVehicle({ name: name.trim() });
      setName("");
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create vehicle.",
      );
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
          placeholder="New vehicle name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          type="button"
          disabled={busy || !name.trim()}
          onClick={() => void onCreate()}
        >
          {busy ? "Adding…" : "Add vehicle"}
        </Button>
      </div>

      {loading && vehicles.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
          Loading vehicles…
        </div>
      ) : vehicles.length === 0 ? (
        <p className="text-sm text-muted-foreground">No vehicles yet.</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {vehicles.map((v) => (
            <li key={v.id}>
              <Link
                href={`/settings/money/vehicles/${v.id}`}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/50"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{v.title}</span>
                  <span className="block text-xs text-muted-foreground">
                    {[v.ownershipLabel, v.details].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {v.monthlyPlanLabel}/mo
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
