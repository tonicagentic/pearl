export type FileFolder = { id: string; name: string; parentId: string | null };
export type FileKind = "note" | "artifact";
export type FilePlacement = { kind: FileKind; id: string; folderId: string };
export type FileFolders = {
  folders: readonly FileFolder[];
  placements: readonly FilePlacement[];
};

export type FileFolderChange =
  | ({ action: "create" } & FileFolder)
  | { action: "rename"; id: string; name: string }
  | { action: "move"; kind: FileKind | "folder"; id: string; parentId: string | null }
  | { action: "remove"; id: string };

export function validFolderName(name: string) {
  return !!name.trim() && name.trim().length <= 255 && !name.includes("\0");
}
