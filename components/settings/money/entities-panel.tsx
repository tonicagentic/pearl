"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2Icon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import {
  createEntity,
  fetchEntities,
  type FinanceEntity,
} from "@/components/finances/api";

export const TAX_CLASS_OPTIONS = [
  { value: "disregarded", label: "Disregarded LLC (pass-through)" },
  { value: "partnership", label: "Partnership" },
  { value: "s_corp", label: "S corporation" },
  { value: "c_corp", label: "C corporation" },
  { value: "individual", label: "Individual" },
] as const;

export function taxClassLabel(taxClass: string) {
  return (
    TAX_CLASS_OPTIONS.find((o) => o.value === taxClass)?.label ?? taxClass
  );
}

/** Settings → Money → Entities list. */
export function EntitiesPanel() {
  const [entities, setEntities] = useState<FinanceEntity[]>([]);
  const [youId, setYouId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [taxClass, setTaxClass] = useState<string>("disregarded");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchEntities();
      setEntities(res.entities);
      setYouId(res.youId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load entities.");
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
      await createEntity({
        name: name.trim(),
        taxClass,
        ownerId: youId,
        percent: 100,
      });
      setName("");
      setTaxClass("disregarded");
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create entity.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <div className="flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-end">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Name</span>
          <input
            className="h-9 rounded-md border bg-background px-3 text-sm"
            placeholder="LLC or business name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="flex min-w-[14rem] flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Tax class</span>
          <select
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={taxClass}
            onChange={(e) => setTaxClass(e.target.value)}
          >
            {TAX_CLASS_OPTIONS.filter((o) => o.value !== "individual").map(
              (o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ),
            )}
          </select>
        </label>
        <Button
          type="button"
          disabled={busy || !name.trim()}
          onClick={() => void onCreate()}
        >
          {busy ? "Adding…" : "Add entity"}
        </Button>
      </div>

      {loading && entities.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
          Loading entities…
        </div>
      ) : entities.length === 0 ? (
        <p className="text-sm text-muted-foreground">No entities yet.</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {entities.map((e) => {
            const isYou = e.id === youId;
            const owner =
              e.owners && e.owners.length > 0
                ? e.owners
                    .map((o) => `${o.ownerName} ${o.percent}%`)
                    .join(", ")
                : null;
            return (
              <li key={e.id}>
                <Link
                  href={`/settings/money/entities/${e.id}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/50"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">
                      {e.name}
                      {isYou ? (
                        <span className="ml-2 text-xs text-muted-foreground">
                          You
                        </span>
                      ) : null}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {[taxClassLabel(e.taxClass), owner]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
