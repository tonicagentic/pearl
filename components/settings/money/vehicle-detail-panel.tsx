"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2Icon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import {
  fetchVehicle,
  patchVehicle,
  type FinanceVehicleDetail,
} from "@/components/finances/api";

/** Settings → Money → Vehicle detail (includes insurance fields). */
export function VehicleDetailPanel({
  vehicleId,
}: {
  readonly vehicleId: string;
}) {
  const [vehicle, setVehicle] = useState<FinanceVehicleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setVehicle(await fetchVehicle(vehicleId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load vehicle.");
    } finally {
      setLoading(false);
    }
  }, [vehicleId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onSave = async () => {
    if (!vehicle) return;
    setSaving(true);
    setError(null);
    setHint(null);
    try {
      const next = await patchVehicle(vehicle.id, {
        name: vehicle.name,
        ownership: vehicle.ownership,
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        estimatedValue: vehicle.estimatedValue,
        insuranceCarrier: vehicle.insuranceCarrier,
        insurancePolicyNumber: vehicle.insurancePolicyNumber,
        insuranceAmount: vehicle.insuranceAmount,
        insuranceCadence: vehicle.insuranceCadence,
        insuranceRenewsOn: vehicle.insuranceRenewsOn,
        notes: vehicle.notes,
      });
      setVehicle(next);
      setHint("Saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !vehicle) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
        Loading…
      </div>
    );
  }
  if (!vehicle) {
    return (
      <p className="text-sm text-destructive">
        {error ?? "Vehicle not found."}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Name</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={vehicle.name}
            onChange={(e) => setVehicle({ ...vehicle, name: e.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Ownership</span>
          <select
            className="h-9 rounded-md border bg-background px-3"
            value={vehicle.ownership}
            onChange={(e) =>
              setVehicle({ ...vehicle, ownership: e.target.value })
            }
          >
            <option value="own">Own</option>
            <option value="lease">Lease</option>
            <option value="borrow">Borrow</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Make</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={vehicle.make ?? ""}
            onChange={(e) =>
              setVehicle({ ...vehicle, make: e.target.value || null })
            }
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Model</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={vehicle.model ?? ""}
            onChange={(e) =>
              setVehicle({ ...vehicle, model: e.target.value || null })
            }
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Year</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            type="number"
            value={vehicle.year ?? ""}
            onChange={(e) =>
              setVehicle({
                ...vehicle,
                year: e.target.value === "" ? null : Number(e.target.value),
              })
            }
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Estimated value</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            type="number"
            value={vehicle.estimatedValue ?? ""}
            onChange={(e) =>
              setVehicle({
                ...vehicle,
                estimatedValue:
                  e.target.value === "" ? null : Number(e.target.value),
              })
            }
          />
        </label>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Auto insurance</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-xs text-muted-foreground">Carrier</span>
            <input
              className="h-9 rounded-md border bg-background px-3"
              value={vehicle.insuranceCarrier ?? ""}
              onChange={(e) =>
                setVehicle({
                  ...vehicle,
                  insuranceCarrier: e.target.value || null,
                })
              }
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-xs text-muted-foreground">Policy number</span>
            <input
              className="h-9 rounded-md border bg-background px-3"
              value={vehicle.insurancePolicyNumber ?? ""}
              onChange={(e) =>
                setVehicle({
                  ...vehicle,
                  insurancePolicyNumber: e.target.value || null,
                })
              }
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-xs text-muted-foreground">Premium amount</span>
            <input
              className="h-9 rounded-md border bg-background px-3"
              type="number"
              value={vehicle.insuranceAmount ?? ""}
              onChange={(e) =>
                setVehicle({
                  ...vehicle,
                  insuranceAmount:
                    e.target.value === "" ? null : Number(e.target.value),
                })
              }
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-xs text-muted-foreground">Cadence</span>
            <select
              className="h-9 rounded-md border bg-background px-3"
              value={vehicle.insuranceCadence}
              onChange={(e) =>
                setVehicle({ ...vehicle, insuranceCadence: e.target.value })
              }
            >
              <option value="monthly">Monthly</option>
              <option value="semi_annual">Semi-annual</option>
              <option value="annual">Annual</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-xs text-muted-foreground">Renews on</span>
            <input
              className="h-9 rounded-md border bg-background px-3"
              type="date"
              value={vehicle.insuranceRenewsOn ?? ""}
              onChange={(e) =>
                setVehicle({
                  ...vehicle,
                  insuranceRenewsOn: e.target.value || null,
                })
              }
            />
          </label>
        </div>
      </section>

      <div>
        <Button type="button" disabled={saving} onClick={() => void onSave()}>
          {saving ? "Saving…" : "Save vehicle"}
        </Button>
      </div>
    </div>
  );
}
