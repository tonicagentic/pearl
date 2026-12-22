import type { ArtifactsPayload, ArtifactDto } from "@/src/artifacts-client";
import type { useFileFolders } from "@/src/file-folders";
import type { NoteSummaryDto } from "@/src/notes-client";
import type { FileFilter, ScopeFilter } from "./library-format";

export type FileFolders = ReturnType<typeof useFileFolders>;
export type Folder = FileFolders["folders"][number];
export type FileSort = "name" | "date";
export type BrowserEntry = {
  id: string;
  name: string;
  parentId: string | null;
} & (
  | { kind: "folder"; count: number }
  | { kind: "note"; note: NoteSummaryDto }
  | { kind: "artifact"; artifact: ArtifactDto; projects: ReadonlyMap<string, string> }
);

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
export const byName = (a: { name: string }, b: { name: string }) =>
  collator.compare(a.name, b.name);

export function folderPath(byId: ReadonlyMap<string, Folder>, id: string | null) {
  const names = [];
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    const folder = byId.get(id);
    if (!folder) break;
    names.unshift(folder.name);
    seen.add(id);
    id = folder.parentId;
  }
  return ["Files", ...names].join(" / ");
}

/** Count all direct children before searching or filtering, including subfolders. */
export function browserEntries(
  folders: readonly Folder[],
  folderFor: FileFolders["folderFor"],
  notes: readonly NoteSummaryDto[],
  files?: ArtifactsPayload,
): BrowserEntry[] {
  const entries: BrowserEntry[] = [];
  const links = new Map<string, Map<string, string>>();
  for (const link of files?.projectLinks ?? []) {
    const projects = links.get(link.pathname) ?? new Map<string, string>();
    projects.set(link.projectId, link.projectName);
    links.set(link.pathname, projects);
  }
  for (const note of notes) {
    entries.push({
      kind: "note", note, id: note.id, name: note.title || "Untitled",
      parentId: folderFor("note", note.id),
    });
  }
  for (const artifact of files?.artifacts ?? []) {
    entries.push({
      kind: "artifact", artifact, id: artifact.pathname, name: artifact.basename,
      projects: links.get(artifact.pathname) ?? new Map(),
      parentId: folderFor("artifact", artifact.pathname),
    });
  }
  const counts = new Map<string, number>();
  for (const { parentId } of [...folders, ...entries]) {
    if (parentId) counts.set(parentId, (counts.get(parentId) ?? 0) + 1);
  }
  for (const folder of folders) {
    entries.push({ ...folder, kind: "folder", count: counts.get(folder.id) ?? 0 });
  }
  return entries;
}

function matchesScope(row: BrowserEntry, scope: ScopeFilter, goalProjectId?: string | null) {
  if (scope === "all") return true;
  if (row.kind === "folder") return false;
  if (row.kind === "note") {
    if (scope === "unlinked") return !row.note.goalId && !row.note.projectId;
    return "projectId" in scope
      ? row.note.projectId === scope.projectId
      : row.note.goalId === scope.goalId;
  }
  if (scope === "unlinked") return row.projects.size === 0;
  const id = "projectId" in scope ? scope.projectId : goalProjectId;
  return !!id && row.projects.has(id);
}

function timestamp(row: BrowserEntry) {
  if (row.kind === "folder") return 0;
  return Date.parse(row.kind === "note" ? row.note.updatedAt : row.artifact.uploadedAt);
}

export function visibleEntries(entries: readonly BrowserEntry[], options: {
  folderId: string | null;
  query: string;
  filter: FileFilter;
  scope: ScopeFilter;
  goalProjectId?: string | null;
  sort: FileSort;
  initialItem?: string;
}) {
  const { folderId, filter, scope, goalProjectId, sort, initialItem } = options;
  const needle = options.query.trim().toLowerCase();
  // Search covers all folders. Root type/project filters also act as collections
  // so existing links such as /library?kind=images still include filed items.
  const acrossFolders = !!needle || (!folderId && (filter !== "all" || scope !== "all"));
  const rows = entries.filter((row) => {
    if (!acrossFolders && row.parentId !== folderId) return false;
    if (filter === "notes" && row.kind !== "note") return false;
    if (filter === "files" && (row.kind !== "artifact" || row.artifact.kind !== "file")) return false;
    if (filter === "images" && (row.kind !== "artifact" || row.artifact.kind !== "image")) return false;
    if (!matchesScope(row, scope, goalProjectId)) return false;
    if (!needle || row.name.toLowerCase().includes(needle)) return true;
    if (row.kind === "note") {
      return [row.note.projectName, row.note.preview].some((s) => s?.toLowerCase().includes(needle));
    }
    return row.kind === "artifact" &&
      [...row.projects.values()].some((name) => name.toLowerCase().includes(needle));
  });
  rows.sort((a, b) =>
    Number(b.kind === "folder") - Number(a.kind === "folder") ||
    Number(b.id === initialItem) - Number(a.id === initialItem) ||
    (sort === "date" ? timestamp(b) - timestamp(a) : 0) ||
    byName(a, b),
  );
  return { rows, acrossFolders };
}
