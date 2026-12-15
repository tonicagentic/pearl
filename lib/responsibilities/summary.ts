/** Pure helpers for Responsibilities evidence and checklist copies. */

export type OccurrenceSnapshot = {
  readonly id: string;
  readonly status: "open" | "resolved";
  readonly resolvedAt: Date | null;
  readonly completionNote: string | null;
  readonly listOccurrence: string | null;
  readonly dueDate: string | null;
};

export type OccurrenceSummary = {
  readonly openIssueId: string | null;
  readonly openIssueDue: string | null;
  readonly lastDoneAt: string | null;
  readonly lastDoneNote: string | null;
  readonly lastDoneOn: string | null;
  readonly recent: readonly {
    readonly id: string;
    readonly resolvedAt: string;
    readonly note: string | null;
    readonly occurrence: string | null;
  }[];
};

export function isTrackedArea(area: {
  readonly trackedAt: Date | string | null;
  readonly name: string;
}): boolean {
  return area.trackedAt != null && area.name.trim().toLowerCase() !== "inbox";
}

export function summarizeOccurrences(
  rows: readonly OccurrenceSnapshot[],
): OccurrenceSummary {
  const open = rows.find((row) => row.status === "open") ?? null;
  const resolved = rows
    .filter(
      (row): row is OccurrenceSnapshot & { resolvedAt: Date } =>
        row.status === "resolved" && row.resolvedAt instanceof Date,
    )
    .sort((left, right) => right.resolvedAt.getTime() - left.resolvedAt.getTime());
  const last = resolved[0] ?? null;
  return {
    openIssueId: open?.id ?? null,
    openIssueDue: open?.dueDate ?? null,
    lastDoneAt: last ? last.resolvedAt.toISOString() : null,
    lastDoneNote: last?.completionNote ?? null,
    lastDoneOn: last?.listOccurrence ?? null,
    recent: resolved.slice(0, 5).map((row) => ({
      id: row.id,
      resolvedAt: row.resolvedAt.toISOString(),
      note: row.completionNote,
      occurrence: row.listOccurrence,
    })),
  };
}

/** Template items already copied onto a task are left alone, even if renamed. */
export function itemsToCopy<T extends { readonly id: string }>(
  existingSourceIds: ReadonlySet<string>,
  templateItems: readonly T[],
): T[] {
  return templateItems.filter((item) => !existingSourceIds.has(item.id));
}

export function sourceIdsOf(
  items: readonly { readonly sourceItemId: string | null }[],
): Set<string> {
  return new Set(
    items
      .map((item) => item.sourceItemId)
      .filter((id): id is string => typeof id === "string" && id.length > 0),
  );
}
