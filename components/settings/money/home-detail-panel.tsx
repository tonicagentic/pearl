"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2Icon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import {
  fetchHome,
  patchHome,
  patchHomeLine,
  type FinanceHomeDetail,
} from "@/components/finances/api";

/** Settings → Money → Home detail. */
export function HomeDetailPanel({ homeId }: { readonly homeId: string }) {
  const [home, setHome] = useState<FinanceHomeDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setHome(await fetchHome(homeId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load home.");
    } finally {
      setLoading(false);
    }
  }, [homeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onSave = async () => {
    if (!home) return;
    setSaving(true);
    setError(null);
    setHint(null);
    try {
      const next = await patchHome(home.id, {
        name: home.name,
        occupancy: home.occupancy,
        addressLine1: home.addressLine1,
        addressLine2: home.addressLine2,
        city: home.city,
        region: home.region,
        postalCode: home.postalCode,
        estimatedValue: home.estimatedValue,
        notes: home.notes,
        isPrimary: home.isPrimary,
      });
      setHome(next);
      setHint("Saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const onSaveLine = async (lineId: string) => {
    if (!home) return;
    const line = home.lines.find((l) => l.id === lineId);
    if (!line) return;
    setSaving(true);
    setError(null);
    try {
      const next = await patchHomeLine(home.id, lineId, {
        name: line.name,
        provider: line.provider,
        amount: line.amount,
        cadence: line.cadence,
        nextDate: line.nextDate,
      });
      setHome(next);
      setHint("Line saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save line.");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !home) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
        Loading…
      </div>
    );
  }
  if (!home) {
    return (
      <p className="text-sm text-destructive">{error ?? "Home not found."}</p>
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
            value={home.name}
            onChange={(e) => setHome({ ...home, name: e.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Occupancy</span>
          <select
            className="h-9 rounded-md border bg-background px-3"
            value={home.occupancy}
            onChange={(e) => setHome({ ...home, occupancy: e.target.value })}
          >
            <option value="rent">Rent</option>
            <option value="own">Own</option>
            <option value="use">Use</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
          <span className="text-xs text-muted-foreground">Address line 1</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={home.addressLine1 ?? ""}
            onChange={(e) =>
              setHome({ ...home, addressLine1: e.target.value || null })
            }
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">City</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={home.city ?? ""}
            onChange={(e) =>
              setHome({ ...home, city: e.target.value || null })
            }
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Region</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={home.region ?? ""}
            onChange={(e) =>
              setHome({ ...home, region: e.target.value || null })
            }
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Postal code</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={home.postalCode ?? ""}
            onChange={(e) =>
              setHome({ ...home, postalCode: e.target.value || null })
            }
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Estimated value</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            type="number"
            value={home.estimatedValue ?? ""}
            onChange={(e) =>
              setHome({
                ...home,
                estimatedValue:
                  e.target.value === "" ? null : Number(e.target.value),
              })
            }
          />
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            checked={home.isPrimary}
            onChange={(e) => setHome({ ...home, isPrimary: e.target.checked })}
          />
          Primary home
        </label>
      </div>

      <div>
        <Button type="button" disabled={saving} onClick={() => void onSave()}>
          {saving ? "Saving…" : "Save home"}
        </Button>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Cost lines</h2>
        {home.lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">No lines yet.</p>
        ) : (
          home.lines.map((line) => (
            <div
              key={line.id}
              className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_6rem_auto]"
            >
              <div>
                <div className="text-xs text-muted-foreground">
                  {line.kindLabel}
                </div>
                <input
                  className="mt-1 h-8 w-full rounded-md border bg-background px-2 text-sm"
                  value={line.name}
                  onChange={(e) =>
                    setHome({
                      ...home,
                      lines: home.lines.map((l) =>
                        l.id === line.id ? { ...l, name: e.target.value } : l,
                      ),
                    })
                  }
                />
              </div>
              <input
                className="h-8 rounded-md border bg-background px-2 text-sm"
                placeholder="Provider"
                value={line.provider ?? ""}
                onChange={(e) =>
                  setHome({
                    ...home,
                    lines: home.lines.map((l) =>
                      l.id === line.id
                        ? { ...l, provider: e.target.value || null }
                        : l,
                    ),
                  })
                }
              />
              <input
                className="h-8 rounded-md border bg-background px-2 text-sm"
                type="number"
                value={line.amount}
                onChange={(e) =>
                  setHome({
                    ...home,
                    lines: home.lines.map((l) =>
                      l.id === line.id
                        ? { ...l, amount: Number(e.target.value) || 0 }
                        : l,
                    ),
                  })
                }
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => void onSaveLine(line.id)}
              >
                Save
              </Button>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
