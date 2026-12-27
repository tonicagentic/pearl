import { driveFilesFromToolResult } from "../drive/tool-result.ts";
import { inlineCodeResult } from "./inline-code-result.ts";

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isImageUrl(value: unknown): boolean {
  if (!hasText(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** Successful results with a standalone UI. Timeline-only activity is not a reply. */
export function hasVisibleToolDeliverable(call: {
  readonly kind: string;
  readonly state: string;
  readonly taskId?: string;
  readonly name: string;
  readonly input?: unknown;
  readonly output?: unknown;
}): boolean {
  if (call.kind !== "tool" || call.state !== "completed" || call.taskId) return false;
  if (inlineCodeResult({ toolName: call.name, args: call.input, result: call.output })) return true;
  let output: unknown = call.output;
  if (typeof output === "string") {
    try { output = JSON.parse(output); } catch { return false; }
  }
  if (!output || typeof output !== "object" || Array.isArray(output)) return false;
  const result = output as Record<string, unknown>;
  if (result.success === false || result.error || result.status === "error") return false;
  switch (call.name) {
    case "generate_image":
      return isImageUrl(result.url);
    case "generate_svg":
      return hasText(result.filePath);
    case "write_file":
      return hasText(result.path);
    case "list_drive_files":
    case "read_drive_file":
      return driveFilesFromToolResult(result).some((file) =>
        hasText(file.id) && hasText(file.name) && file.mimeType !== "application/vnd.google-apps.folder");
    default:
      return false;
  }
}
