/**
 * Sanitize tool args for user-visible chips and status labels.
 */

export function basename(path: string): string {
  return path.split("/").pop() || path;
}

/** True when a progress label looks like a raw path, tool id, or edit prefix. */
export function isProgrammaticProgressLabel(
  label: string,
  toolName: string,
): boolean {
  const trimmed = label.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (lower === toolName.toLowerCase()) return true;
  if (lower === humanizeSnake(toolName).toLowerCase()) return true;
  if (/^edit\s+\//i.test(trimmed) || /^edit\s+[a-z]:\\/i.test(trimmed)) {
    return true;
  }
  if (trimmed.startsWith("/") || trimmed.includes(":\\")) return true;
  if (/^`{1,3}/.test(trimmed)) return true;
  return false;
}

export function humanizeSnake(toolName: string): string {
  const bare = toolName.includes("__")
    ? (toolName.split("__").pop() ?? toolName)
    : toolName;
  const spaced = bare.replace(/[_-]+/g, " ").trim();
  if (!spaced) return toolName;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function formatSkillChip(skill: string): string {
  const leaf = skill.split("/").pop() ?? skill;
  return leaf
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Light normalization for Gmail query chips. */
export function formatGmailQueryChip(query: string): string {
  const q = query.trim();
  if (!q) return q;
  const unread = /^is:\s*unread$/i.test(q);
  if (unread) return "unread";
  return q;
}

export function formatFileIdChip(toolName: string, fileId: string): string {
  if (
    toolName === "read_drive_file" ||
    toolName === "list_drive_files" ||
    toolName === "transcribe_drive_audio"
  ) {
    if (/^[a-zA-Z0-9_-]{20,}$/.test(fileId)) return "Drive file";
  }
  return fileId;
}

/** Strip common monorepo command prefixes for timeline chips. */
export function formatCommandChip(command: string): string {
  const line = command.split("\n")[0]!.trim();
  const prefixes = [
    "pnpm exec ",
    "pnpm --dir mobile exec ",
    "pnpm ",
    "npx ",
  ];
  for (const prefix of prefixes) {
    if (line.startsWith(prefix)) return line.slice(prefix.length).slice(0, 200);
  }
  return line.slice(0, 200);
}

export function sanitizeReasoningHeading(raw: string): string {
  let text = raw.trim();
  text = text.replace(/^\*\*([^*]+)\*\*/, "$1").trim();
  text = text.replace(/\*\*/g, "").trim();
  return text;
}