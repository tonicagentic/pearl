"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2Icon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import {
  fetchTaxProfile,
  putTaxProfile,
  type TaxProfile,
} from "@/components/finances/api";

const FILING = [
  { value: "single", label: "Single" },
  { value: "mfj", label: "Married filing jointly" },
  { value: "mfs", label: "Married filing separately" },
  { value: "hoh", label: "Head of household" },
] as const;

/** Settings → Money → Tax profile form. */
export function TaxProfilePanel() {
  const [profile, setProfile] = useState<TaxProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [ssn, setSsn] = useState("");
  const [spouseSsn, setSpouseSsn] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchTaxProfile();
      setProfile(res.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load profile.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const update = <K extends keyof TaxProfile>(key: K, value: TaxProfile[K]) => {
    setProfile((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const onSave = async () => {
    if (!profile) return;
    setSaving(true);
    setError(null);
    setHint(null);
    try {
      await putTaxProfile({
        filingStatus: profile.filingStatus,
        residentState: profile.residentState,
        legalName: profile.legalName,
        occupation: profile.occupation,
        addressLine1: profile.addressLine1,
        addressLine2: profile.addressLine2,
        city: profile.city,
        state: profile.state,
        zip: profile.zip,
        phone: profile.phone,
        spouseLegalName: profile.spouseLegalName,
        notes: profile.notes,
        ...(ssn.replace(/\D/g, "").length === 9 ? { ssn } : {}),
        ...(spouseSsn.replace(/\D/g, "").length === 9
          ? { spouseSsn }
          : {}),
      });
      setSsn("");
      setSpouseSsn("");
      setHint("Saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !profile) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
        Loading tax profile…
      </div>
    );
  }

  if (!profile) {
    return (
      <p className="text-sm text-destructive">
        {error ?? "Tax profile unavailable."}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Filing status</span>
          <select
            className="h-9 rounded-md border bg-background px-3"
            value={profile.filingStatus}
            onChange={(e) => update("filingStatus", e.target.value)}
          >
            {FILING.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Resident state</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={profile.residentState}
            maxLength={2}
            onChange={(e) =>
              update("residentState", e.target.value.toUpperCase())
            }
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Legal name</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={profile.legalName ?? ""}
            onChange={(e) => update("legalName", e.target.value || null)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Occupation</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={profile.occupation ?? ""}
            onChange={(e) => update("occupation", e.target.value || null)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
          <span className="text-xs text-muted-foreground">Address line 1</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={profile.addressLine1 ?? ""}
            onChange={(e) => update("addressLine1", e.target.value || null)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
          <span className="text-xs text-muted-foreground">Address line 2</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={profile.addressLine2 ?? ""}
            onChange={(e) => update("addressLine2", e.target.value || null)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">City</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={profile.city ?? ""}
            onChange={(e) => update("city", e.target.value || null)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">State</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={profile.state ?? ""}
            maxLength={2}
            onChange={(e) => update("state", e.target.value.toUpperCase() || null)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">ZIP</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={profile.zip ?? ""}
            onChange={(e) => update("zip", e.target.value || null)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Phone</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={profile.phone ?? ""}
            onChange={(e) => update("phone", e.target.value || null)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">
            SSN
            {profile.hasSsn && profile.ssnLast4
              ? ` (••••${profile.ssnLast4})`
              : ""}
          </span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={ssn}
            inputMode="numeric"
            autoComplete="off"
            placeholder="Enter to update"
            onChange={(e) => setSsn(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">Spouse legal name</span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={profile.spouseLegalName ?? ""}
            onChange={(e) =>
              update("spouseLegalName", e.target.value || null)
            }
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-muted-foreground">
            Spouse SSN
            {profile.hasSpouseSsn && profile.spouseSsnLast4
              ? ` (••••${profile.spouseSsnLast4})`
              : ""}
          </span>
          <input
            className="h-9 rounded-md border bg-background px-3"
            value={spouseSsn}
            inputMode="numeric"
            autoComplete="off"
            placeholder="Enter to update"
            onChange={(e) => setSpouseSsn(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
          <span className="text-xs text-muted-foreground">Notes</span>
          <textarea
            className="min-h-[4.5rem] rounded-md border bg-background px-3 py-2"
            value={profile.notes ?? ""}
            onChange={(e) => update("notes", e.target.value || null)}
          />
        </label>
      </div>

      <div>
        <Button type="button" disabled={saving} onClick={() => void onSave()}>
          {saving ? "Saving…" : "Save tax profile"}
        </Button>
      </div>
    </div>
  );
}
