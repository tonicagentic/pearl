"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { fieldLabels, suggestProfile } from "@/lib/memory/import-review";
import type { MemoryEntry } from "@/lib/memory/file-document";

export default function MemorySettings({ entries, historyEnabled, version }: {
  entries: MemoryEntry[]; historyEnabled: boolean; version?: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  async function change(op: string, entry?: MemoryEntry) {
    setBusy(true);
    setError("");
    try {
      const body = { op, index: entry?.index, expectedRevision: entry?.revision };
      let data: Record<string, unknown> = body;
      if (op === "add" || op === "update") {
        const text = prompt("Save a lasting preference. Use Identity for personal details.", entry?.text ?? "")?.trim();
        if (!text || text === entry?.text) return;
        data = { ...body, text };
      }
      if (op === "clear") {
        if (!confirm("Forget all saved preferences and stop recalling earlier chats? Your Profile and chat transcripts will remain.")) return;
        data = { op, expectedVersion: version };
      }
      if (op === "history") data = { op, enabled: !historyEnabled };
      if (op === "pin") data = { ...body, pinned: !entry?.pinned };
      if (op === "remove" && !confirm("Forget this preference? This will not change Profile.")) return;
      if (op === "promote" && entry) {
        const suggestion = suggestProfile(entry.text);
        if (!suggestion) return;
        const response = await fetch("/api/profile", { cache: "no-store" });
        if (!response.ok) throw new Error();
        const before = (await response.json()).profile?.[suggestion.field] ?? null;
        const label = fieldLabels[suggestion.field];
        const after = prompt(`Review ${label}${suggestion.field === "birthdate" ? " (YYYY-MM-DD)" : ""}`, suggestion.text)?.trim();
        if (!after || !confirm(`Move to Profile and remove this memory?\n${label}: ${before ?? "Empty"} → ${after}`)) return;
        data = { ...body, before, after, approved: true };
      }
      const result = await fetch("/api/memory", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      });
      if (!result.ok) throw new Error();
      setFilter("");
      router.refresh();
    } catch {
      setError("Could not save that change. Check the value and refresh before trying again.");
    } finally { setBusy(false); }
  }
  return (
    <section className="space-y-4 text-sm">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={historyEnabled} disabled={busy} onChange={() => void change("history")} />
        Use relevant past Pearl chats in replies
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-medium">Saved preferences ({entries.length})</h2>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void change("add")}>Add preference</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void change("clear")}>Clear memory</Button>
      </div>
      <p className="text-muted-foreground">Pinned preferences get priority in every eligible chat. Other preferences are recalled when relevant.</p>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {entries.length > 10 && <input type="search" className="w-full rounded-md border p-2"
        aria-label="Search preferences" placeholder="Search preferences" value={filter}
        onChange={event => setFilter(event.target.value)} />}
      <ul className="divide-y">
        {entries.filter(e => e.text.toLowerCase().includes(filter.toLowerCase())).map(entry => {
          const review = entry.source === "legacy" && suggestProfile(entry.text);
          return <li key={entry.index} className="flex flex-wrap items-center gap-2 py-3">
            <div className="min-w-48 flex-1 break-words">
              <p>{entry.text}</p>
              <span className="text-xs text-muted-foreground">
                {entry.projectId ? "Project · " : ""}{review ? "Review identity" : entry.pinned ? "Pinned" : "Searchable"}
              </span>
            </div>
            {!review && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void change("update", entry)}>Edit</Button>}
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void change(review ? "promote" : "pin", entry)}>
              {review ? "Review for Profile" : entry.pinned ? "Unpin" : "Pin"}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void change("remove", entry)}>Forget</Button>
          </li>;
        })}
      </ul>
    </section>
  );
}
