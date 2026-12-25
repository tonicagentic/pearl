"use client";

import { useState } from "react";
import Link from "next/link";
import { coverageLabels, filterCatalogEntries, type CatalogEntry } from "@/lib/api-docs/portal";

export function EndpointCatalog({ entries }: { entries: CatalogEntry[] }) {
  const [query, setQuery] = useState("");
  const visible = filterCatalogEntries(entries, query);
  const groups = new Map<string, CatalogEntry[]>();
  for (const entry of visible) {
    const group = groups.get(entry.group);
    if (group) group.push(entry);
    else groups.set(entry.group, [entry]);
  }

  return (
    <div className="space-y-4">
      <label className="block text-sm font-medium">
        Filter endpoints
        <input
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="e.g. POST /api/chats"
          className="mt-2 block w-full rounded-lg border bg-fd-background px-3 py-2"
        />
      </label>
      <p className="text-sm text-fd-muted-foreground" aria-live="polite">
        {visible.length} of {entries.length} operations
      </p>
      {visible.length === 0 && <p>No endpoints match your filter.</p>}
      {Array.from(groups).sort(([a], [b]) => a.localeCompare(b)).map(([group, operations]) => (
        <details key={group} open={query.trim() ? true : undefined} className="rounded-lg border px-4 py-3">
          <summary className="cursor-pointer font-medium">{group} ({operations.length})</summary>
          <ul className="mt-2 divide-y">
            {operations.map(({ method, path, coverage, href }) => (
              <li key={`${method} ${path}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm">
                <span className="w-16 shrink-0 font-mono font-semibold">{method.toUpperCase()}</span>
                {href ? (
                  <Link className="min-w-0 wrap-anywhere underline underline-offset-2" href={href} prefetch={false}>
                    <span className="sr-only">{method.toUpperCase()} </span><code>{path}</code>
                  </Link>
                ) : <code className="min-w-0 wrap-anywhere">{path}</code>}
                <span className="text-xs text-fd-muted-foreground">
                  {coverageLabels[coverage]}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}
