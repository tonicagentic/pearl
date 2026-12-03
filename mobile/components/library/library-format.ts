/**
 * Pure Library helpers — parse route params and format row copy.
 * Kept free of React/Query imports so they are unit-testable.
 */

export type KindFilter =
  | "all"
  | "notes"
  | "files"
  | "images"
  | "quotes"
  | "templates";

export type ScopeFilter =
  | "all"
  | "unlinked"
  | { readonly projectId: string }
  | { readonly goalId: string };

export function parseKindParam(raw: string | string[] | undefined): KindFilter {
  const value = typeof raw === "string" ? raw : Array.isArray(raw) ? raw[0] : "";
  if (
    value === "notes" ||
    value === "files" ||
    value === "images" ||
    value === "quotes" ||
    value === "templates"
  ) {
    return value;
  }
  return "all";
}

export function formatSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatSynced(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
  });
}

/** Date + time so same-day notes stay distinguishable in the list. */
export function formatNoteUpdatedAt(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function libraryEmptyCopy(input: {
  readonly hasItems: boolean;
  readonly hasQuotes: boolean;
  readonly hasNotes: boolean;
  readonly filter: KindFilter;
  readonly scopeFilter: ScopeFilter;
}): string {
  const hasAnything = input.hasItems || input.hasQuotes || input.hasNotes;
  if (!hasAnything) {
    return "Nothing in your library yet. Notes you write, files Pearl saves, and quotes from chat all show up here.";
  }
  if (input.filter === "quotes") {
    return "No quotes yet. Bookmark text from a chat to save it here.";
  }
  if (input.scopeFilter !== "all") {
    if (input.hasQuotes) {
      return "No matches in this scope. Quotes aren’t filtered by project — choose All to see them.";
    }
    return "No matches in this scope.";
  }
  return "No matches.";
}

/** Normalize an expo-router search param that may be string | string[]. */
export function parseSingleParam(raw: string | string[] | undefined): string | undefined {
  return typeof raw === "string" ? raw : Array.isArray(raw) ? raw[0] : undefined;
}

/** Bind for the "New note" action exposed by LibraryHubBody. */
export type LibraryCreateNoteBind = {
  readonly createNote: () => void;
  readonly creatingNote: boolean;
};
