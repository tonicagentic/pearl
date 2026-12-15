"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { readCitationGroups } from "@/lib/memory/import-citations";
import {
  approvedItems, CHUNK_SIZE, fieldLabels, fields, reviewRow, suggestProfile,
  type Field, type ImportItem, type ImportProgress, type ReviewRow,
} from "@/lib/memory/import-review";
import type { ProfileFormInput } from "@/lib/profile/validation";

const endpoint = "/api/memory/import";
type Review = { rows: ReviewRow[]; profile: ProfileFormInput; receipt: string };
type Job = {
  op: "apply" | "undo";
  receipt: string;
  pending: ImportItem[];
  count: number;
  skipped: number;
};

export default function MemoryImport() {
  const router = useRouter();
  const [review, setReview] = useState<Review | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(files: File[]) {
    setBusy(true);
    setError("");
    try {
      const groups = await readCitationGroups(files);
      if (!groups.length) {
        setError("No saved or general memory citations found in these files.");
        return;
      }
      const response = await fetch(endpoint, { cache: "no-store" });
      if (!response.ok) {
        setError("Could not load your Profile. Check that you’re signed in and try again.");
        return;
      }
      const { profile, receipt } = await response.json();
      setReview({ rows: groups.map(reviewRow), profile, receipt });
    } catch {
      setError("Could not read the files. Choose conversation JSON files from an unzipped ChatGPT export.");
    } finally {
      setBusy(false);
    }
  }

  async function run(start: Job) {
    setError("");
    setBusy(true);
    setReview(null);
    setJob(start);
    let current = start;
    try {
      while (current.op === "apply" ? current.pending.length : current.count) {
        const { op, receipt, pending } = current;
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            op, receipt, items: op === "apply" ? pending.slice(0, CHUNK_SIZE) : undefined,
          }),
        });
        if (!response.ok) throw new Error();
        const result: ImportProgress = await response.json();
        current = {
          op, pending: pending.slice(result.processed), receipt: result.receipt,
          count: result.count, skipped: current.skipped + result.skipped,
        };
        setJob(current);
        if (result.failed || !result.processed) throw new Error();
      }
    } catch {
      setError("Stopped before finishing. Check your account and connection, then retry.");
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  function reset() {
    setError("");
    setJob(null);
    setReview(null);
  }

  return (
    <details className="rounded-lg border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-medium">Import memories from ChatGPT</summary>
      <div className="mt-3 space-y-3">
        {!review && !job && (
          <>
            <p className="text-muted-foreground">
              Choose one or more conversation JSON files. Your browser reads them locally.
              Only memories and Profile changes you approve are sent to Pearl.
            </p>
            <input
              type="file" multiple accept=".json,application/json" disabled={busy}
              aria-label="ChatGPT conversation files"
              className="max-w-full file:mr-2 file:cursor-pointer file:rounded-md file:border file:px-3 file:py-1.5"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (files.length) void load(files);
              }}
            />
            {busy && <p role="status">Reading citations…</p>}
          </>
        )}
        {review && (
          <ReviewList
            review={review}
            change={(rows) => setReview({ ...review, rows })}
            cancel={reset}
            submit={(pending) => void run({
              op: "apply", receipt: review.receipt, pending, count: 0, skipped: 0,
            })}
          />
        )}
        {job && (
          <>
            <p role="status">
              {job.op === "apply"
                ? `${job.count} saved. ${job.pending.length} pending.`
                : job.count ? `Undoing import: ${job.count} remaining.` : "Undo complete."}
              {job.skipped > 0 && ` Left ${job.skipped} unchanged (duplicate, missing or edited).`}
            </p>
            {!busy && (
              <div className="flex flex-wrap items-center gap-2">
                {error && <Button size="sm" onClick={() => void run(job)}>Retry</Button>}
                {job.op === "apply" && job.count > 0 && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => void run({
                      ...job, op: "undo", pending: [], skipped: 0,
                    })}>Undo import</Button>
                    <span className="text-xs text-muted-foreground">Available until you finish or leave this page.</span>
                  </>
                )}
                <Button size="sm" variant="ghost" onClick={reset}>Finish</Button>
              </div>
            )}
          </>
        )}
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </div>
    </details>
  );
}

function ReviewList({ review, change, cancel, submit }: {
  review: Review;
  change(rows: ReviewRow[]): void;
  cancel(): void;
  submit(items: ImportItem[]): void;
}) {
  const { rows, profile } = review;
  const selected = rows.filter((r) => r.approved && !r.field);
  const changes = rows.filter((r) => r.approved && r.field);
  const sections = [
    ["Profile changes", rows.filter((r) => r.field)],
    ["Saved memories", rows.filter((r) => !r.field && r.kind === "user_memory")],
    ["General snippets", rows.filter((r) => !r.field && r.kind === "general_memory")],
  ] as const;

  function merge() {
    const merged: ReviewRow = {
      ...selected[0], approved: false, pinned: selected.some((r) => r.pinned),
      variants: selected.flatMap((r) => r.variants),
      text: selected.map((r) => r.text).join(" "),
    };
    change([merged, ...rows.filter((r) => !selected.includes(r))]);
  }

  let items: ImportItem[] = [];
  let invalid = "";
  try {
    items = approvedItems(rows, profile);
  } catch (error) {
    invalid = error instanceof Error ? error.message : "Check the selected items.";
  }

  return (
    <>
      <p className="text-muted-foreground">
        Citations can be outdated. Check each one, remove private details and move identity facts to Profile.
        Editing a proposal clears its approval.
      </p>
      <div className="max-h-[55vh] overflow-y-auto rounded-md border px-3">
        {sections.map(([title, group]) => !group.length ? null : (
          <section key={title} className="divide-y">
            <h3 className="py-2 font-medium">{title} ({group.length})</h3>
            {group.map((row) => {
              const { field } = row;
              const update = (patch: Partial<ReviewRow>) => change(rows.map((r) =>
                r === row ? { ...r, approved: false, ...patch } : r,
              ));
              return (
                <div key={row.id} className="space-y-2 py-3">
                  {(field || row.variants.length > 1) && (
                    <div className="space-y-1 text-xs text-muted-foreground">
                      <p>{row.kind === "user_memory" ? "Saved" : "General"} · Choose a wording or edit below</p>
                      {row.variants.map((variant, index) => (
                        <button
                          key={index} type="button"
                          className="block w-full cursor-pointer rounded bg-muted p-2 text-left wrap-anywhere hover:underline"
                          onClick={() => update(suggestProfile(variant) ?? { text: variant })}
                        >{variant}</button>
                      ))}
                    </div>
                  )}
                  <select
                    aria-label="Save to" className="max-w-full rounded-md border bg-background p-1 text-xs"
                    value={field ?? ""}
                    onChange={(event) => update({
                      field: (event.target.value || null) as Field | null, pinned: false,
                    })}
                  >
                    {!row.variants.some(suggestProfile) && <option value="">Memory</option>}
                    {fields.map((key) => <option value={key} key={key}>Profile · {fieldLabels[key]}</option>)}
                  </select>
                  {field && (
                    <p className="wrap-anywhere text-xs text-muted-foreground">
                      Current: {profile[field] ?? "Not set"} → Proposed{field === "birthdate" && " (YYYY-MM-DD)"}:
                    </p>
                  )}
                  <Textarea
                    aria-label={field ? `Proposed ${fieldLabels[field]}` : "Proposed memory"}
                    value={row.text} spellCheck={false} autoComplete="off"
                    onChange={(event) => update({ text: event.target.value })}
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={row.approved}
                        onChange={(event) => update({ approved: event.target.checked })} />
                      {field ? `Approve ${fieldLabels[field]} change` : "Import"}
                    </label>
                    {!field && (
                      <label className="flex items-center gap-1.5">
                        <input type="checkbox" checked={row.pinned}
                          onChange={(event) => update({ pinned: event.target.checked, approved: row.approved })} />
                        Pin
                      </label>
                    )}
                    <Button size="xs" variant="ghost" onClick={() => change(rows.filter((r) => r !== row))}>
                      Reject
                    </Button>
                  </div>
                </div>
              );
            })}
          </section>
        ))}
        {!rows.length && <p className="py-3">No candidates left.</p>}
      </div>
      {invalid && <p role="alert" className="text-destructive">{invalid}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!items.length} onClick={() => submit(items)}>
          Import ({selected.length} memories, {changes.length} Profile changes)
        </Button>
        {selected.length > 1 && (
          <Button size="sm" variant="outline" onClick={merge}>Merge selected memories</Button>
        )}
        <Button size="sm" variant="ghost" onClick={cancel}>Cancel</Button>
      </div>
    </>
  );
}
