/**
 * Pure Files helpers — parse route params and format row copy.
 * Kept free of React/Query imports so they are unit-testable.
 */

export type KindFilter =
  | "all"
  | "notes"
  | "files"
  | "images"
  | "quotes"
  | "templates";

/** Quotes and templates are legacy deep links to separate screens. */
export type FileFilter = Exclude<KindFilter, "quotes" | "templates">;

export const fileFilterLabels = {
  all: "All types",
  notes: "Documents",
  files: "Files",
  images: "Images",
} satisfies Record<FileFilter, string>;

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

/** Compact relative/short date for Space-style list subtitles. */
export function formatLibraryListDate(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  // Compare local calendar days, including 23- and 25-hour days.
  const day = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  const days = (day(now) - day(date)) / 86_400_000;
  if (days === 0) {
    return date.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
  }
  if (days > 0 && days < 7) {
    return days === 1 ? "Yesterday" : `${days} days ago`;
  }
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

export function scopeFilterLabel(
  scope: ScopeFilter,
  projects: readonly {
    readonly projectId: string;
    readonly projectName: string;
  }[],
  goals: readonly { readonly goalId: string; readonly title: string }[],
): string {
  if (scope === "all") return "All";
  if (scope === "unlinked") return "Unlinked";
  if ("projectId" in scope) {
    return (
      projects.find((row) => row.projectId === scope.projectId)?.projectName ??
      "Project"
    );
  }
  return goals.find((row) => row.goalId === scope.goalId)?.title ?? "Goal";
}

export function libraryEmptyCopy(input: {
  readonly folderId?: string | null;
  readonly filtered: boolean;
  readonly offline: boolean;
}): string {
  if (input.filtered) return input.offline ? "No saved matches" : "No matches";
  if (input.offline) return "No files saved offline";
  return input.folderId ? "This folder is empty" : "No files yet";
}

/** Normalize an expo-router search param that may be string | string[]. */
export function parseSingleParam(raw: string | string[] | undefined): string | undefined {
  return typeof raw === "string" ? raw : Array.isArray(raw) ? raw[0] : undefined;
}

export function fileFilterLabel(
  filter: FileFilter,
  scope: ScopeFilter,
  scopeLabel: string,
) {
  if (scope === "all") return filter === "all" ? "Filter" : fileFilterLabels[filter];
  return filter === "all" ? scopeLabel : `${fileFilterLabels[filter]} · ${scopeLabel}`;
}
