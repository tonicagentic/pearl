"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2Icon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import {
  createHealthPlan,
  fetchHealth,
  fetchHomes,
  fetchVehicles,
  patchHealthPlan,
  type FinanceHomeListItem,
  type FinanceVehicleListItem,
  type HealthPlan,
} from "@/components/finances/api";

/** Settings → Money → Insurance hub. */
export function InsurancePanel() {
  // Defer current year off the prerender path (Cache Components).
  const [year, setYear] = useState<number | null>(null);
  const [plans, setPlans] = useState<HealthPlan[]>([]);
  const [vehicles, setVehicles] = useState<FinanceVehicleListItem[]>([]);
  const [homes, setHomes] = useState<FinanceHomeListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [carrier, setCarrier] = useState("");
  const [planName, setPlanName] = useState("");
  const [coverageType, setCoverageType] = useState("medical");
  const [premiumMonthly, setPremiumMonthly] = useState("");

  useEffect(() => {
    setYear(new Date().getFullYear());
  }, []);

  const load = useCallback(async () => {
    if (year == null) return;
    setLoading(true);
    setError(null);
    try {
      const [health, v, h] = await Promise.all([
        fetchHealth(year),
        fetchVehicles(),
        fetchHomes(),
      ]);
      setPlans(health.plans);
      setVehicles(v.vehicles);
      setHomes(h.homes);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load insurance.",
      );
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreate = async () => {
    if (year == null || !carrier.trim() || !planName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await createHealthPlan({
        year,
        coverageType,
        carrier: carrier.trim(),
        planName: planName.trim(),
        premiumMonthly: Number(premiumMonthly) || 0,
      });
      setCarrier("");
      setPlanName("");
      setPremiumMonthly("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create plan.");
    } finally {
      setBusy(false);
    }
  };

  const onToggleHsa = async (plan: HealthPlan) => {
    setBusy(true);
    try {
      await patchHealthPlan(plan.id, { hsaEligible: !plan.hsaEligible });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update plan.");
    } finally {
      setBusy(false);
    }
  };

  if (loading && plans.length === 0 && vehicles.length === 0) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
        Loading insurance…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Health plans ({year})</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            className="h-9 rounded-md border bg-background px-3 text-sm"
            placeholder="Carrier"
            value={carrier}
            onChange={(e) => setCarrier(e.target.value)}
          />
          <input
            className="h-9 rounded-md border bg-background px-3 text-sm"
            placeholder="Plan name"
            value={planName}
            onChange={(e) => setPlanName(e.target.value)}
          />
          <select
            className="h-9 rounded-md border bg-background px-3 text-sm"
            value={coverageType}
            onChange={(e) => setCoverageType(e.target.value)}
          >
            <option value="medical">Medical</option>
            <option value="dental">Dental</option>
            <option value="vision">Vision</option>
          </select>
          <input
            className="h-9 rounded-md border bg-background px-3 text-sm"
            type="number"
            placeholder="Monthly premium"
            value={premiumMonthly}
            onChange={(e) => setPremiumMonthly(e.target.value)}
          />
        </div>
        <div>
          <Button
            type="button"
            disabled={busy || !carrier.trim() || !planName.trim()}
            onClick={() => void onCreate()}
          >
            {busy ? "Adding…" : "Add health plan"}
          </Button>
        </div>
        {plans.length === 0 ? (
          <p className="text-sm text-muted-foreground">No health plans yet.</p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border">
            {plans.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium">
                    {p.carrier} · {p.planName}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {p.coverageType} · {p.premiumMonthlyLabel}/mo
                    {p.hsaEligible ? " · HSA" : ""}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void onToggleHsa(p)}
                >
                  {p.hsaEligible ? "Clear HSA" : "Mark HSA"}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Auto insurance</h2>
        {vehicles.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No vehicles yet.{" "}
            <Link href="/settings/money/vehicles" className="underline">
              Add a vehicle
            </Link>
          </p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border">
            {vehicles.map((v) => (
              <li key={v.id}>
                <Link
                  href={`/settings/money/vehicles/${v.id}`}
                  className="block px-4 py-3 text-sm hover:bg-muted/50"
                >
                  <span className="font-medium">{v.title}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Edit carrier, premium, and renewal
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Home insurance</h2>
        {homes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No homes yet.{" "}
            <Link href="/settings/money/homes" className="underline">
              Add a home
            </Link>
          </p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border">
            {homes.map((h) => (
              <li key={h.id}>
                <Link
                  href={`/settings/money/homes/${h.id}`}
                  className="block px-4 py-3 text-sm hover:bg-muted/50"
                >
                  <span className="font-medium">{h.name}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Edit insurance cost lines on the home
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
