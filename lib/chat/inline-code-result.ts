import {
  bareToolName,
  isDeployVercelTool,
  isEasBuildRunTool,
  isEasUpdateTool,
  watchFromToolOutput,
  type WatchSnapshot,
} from "../watch/deploy.ts";
import { parseCoderHandoff, type CoderHandoff } from "./coder-receipt.ts";

/** Root Code calls, including namespaced connection tools, own their own cards. */
export function inlineCodeToolName(toolName: string): string | null {
  const name = bareToolName(toolName);
  return name === "report_handoff" ||
    name === "repo_draft_pr" ||
    name === "publish_dev_server" ||
    name === "pin_expo_preview" ||
    isDeployVercelTool(name) ||
    isEasBuildRunTool(name) ||
    isEasUpdateTool(name)
    ? name
    : null;
}

type InlineCodeResult =
  | { readonly kind: "receipt"; readonly handoff: CoderHandoff }
  | { readonly kind: "watch"; readonly handle: WatchSnapshot };

/** Only deployment handles can be useful before the tool settles. */
export function inlineCodeResult(part: {
  readonly toolName: string;
  readonly args?: unknown;
  readonly result?: unknown;
  readonly status?: { readonly type?: string };
  readonly isError?: boolean;
  readonly approval?: { readonly approved?: boolean };
}): InlineCodeResult | null {
  if (
    part.result == null ||
    part.isError ||
    part.status?.type === "requires-action" ||
    part.status?.type === "incomplete" ||
    (part.approval != null && part.approval.approved !== true)
  ) return null;

  const name = inlineCodeToolName(part.toolName);
  if (!name) return null;
  let output = part.result;
  if (typeof output === "string" && output.trimStart().startsWith("{")) {
    try {
      output = JSON.parse(output);
    } catch {
      return null;
    }
  }

  if (isDeployVercelTool(name) || isEasBuildRunTool(name) || isEasUpdateTool(name)) {
    const handle = watchFromToolOutput(name, output, part.args);
    return handle ? { kind: "watch", handle } : null;
  }

  if (part.status?.type === "running" || !output || typeof output !== "object") {
    return null;
  }
  const record = output as Record<string, unknown>;
  if (record.status === "error") return null;
  if (name === "report_handoff" || name === "repo_draft_pr") {
    const handoff = parseCoderHandoff(record);
    if (name === "repo_draft_pr" && !handoff?.pullRequest) return null;
    return handoff ? { kind: "receipt", handoff } : null;
  }

  // A sandbox URL or pinned simulator is a preview, not a pollable deployment.
  const expo = name === "pin_expo_preview";
  const url = expo ? record.previewUrl : record.url;
  if (typeof url !== "string") return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  } catch {
    return null;
  }
  const label = typeof record.label === "string" ? record.label.trim() : "";
  return {
    kind: "receipt",
    handoff: {
      summary: label || (expo ? "Expo preview" : "Development preview"),
      preview: { url },
    },
  };
}
