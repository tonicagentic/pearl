"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  fetchEntities,
  patchEntity,
  type FinanceEntity,
} from "@/components/finances/api";
import {
  TAX_CLASS_OPTIONS,
  taxClassLabel,
} from "@/components/settings/money/entities-panel";

/** Settings → Money → Entity detail. */
export function EntityDetailPanel({
  entityId,
}: {
  readonly entityId: string;
}) {
  const router = useRouter();
  const [entity, setEntity] = useState<FinanceEntity | null>(null);
  const [youId, setYouId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [taxClass, setTaxClass] = useState("disregarded");
  const [notes, setNotes] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchEntities();
      setYouId(res.youId);
      const found = res.entities.find((e) => e.id === entityId) ?? null;
      setEntity(found);
      if (found) {
        setName(found.name);
        setTaxClass(found.taxClass);
        setNotes(found.notes ?? "");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load entity.");
    } finally {
      setLoading(false);
    }
  }, [entityId]);

  useEffect(() => {
    void load();
  }, [load]);

  const isYou = entity?.id === youId;

  const onSave = async () => {
    if (!entity) return;
    setSaving(true);
    setError(null);
    setHint(null);
    try {
      await patchEntity(entity.id, {
        name: name.trim(),
        taxClass: isYou ? "individual" : taxClass,
        notes: notes.trim() || null,
      });
      setHint("Saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !entity) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
        Loading entity…
      </div>
    );
  }

  if (!entity) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-destructive">
          {error ?? "Entity not found."}
        </p>
        <Button
          type="button"
          variant="secondary"
          onClick={() => router.push("/settings/money/entities")}
        >
          Back to entities
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground">Name</span>
        <input
          className="h-9 rounded-md border bg-background px-3 text-sm"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground">Tax class</span>
        {isYou ? (
          <p className="text-sm">{taxClassLabel("individual")}</p>
        ) : (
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
        )}
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground">Notes</span>
        <textarea
          className="min-h-[5rem] rounded-md border bg-background px-3 py-2 text-sm"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>

      {entity.owners && entity.owners.length > 0 ? (
        <div className="rounded-lg border px-3 py-2 text-sm">
          <p className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Ownership
          </p>
          <ul className="flex flex-col gap-1">
            {entity.owners.map((o) => (
              <li key={o.ownerEntityId}>
                {o.ownerName} · {o.percent}%
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={saving || !name.trim()}
          onClick={() => void onSave()}
        >
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => router.push("/settings/money/entities")}
        >
          Back
        </Button>
      </div>
    </div>
  );
}
