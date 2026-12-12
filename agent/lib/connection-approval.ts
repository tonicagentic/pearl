import type { Approval } from "eve/tools/approval";

import { formatApprovalPrompt } from "@/lib/chat/approval-brief";
import { isPlanMode } from "./turn-context.ts";

/** Strip eve's `<connection>__` prefix from a qualified MCP tool name. */
export function bareConnectionToolName(toolName: string): string {
  const index = toolName.lastIndexOf("__");
  return index === -1 ? toolName : toolName.slice(index + 2);
}

export type WriteApprovalDeps = {
  /** Injectable for unit tests; production reads the turn's client intent. */
  readonly planMode?: () => boolean;
};

function readPlanMode(): boolean {
  try {
    return isPlanMode();
  } catch {
    // Turn state unreadable: fall through to approval, which still blocks
    // the write until a person confirms it.
    return false;
  }
}

function asInputRecord(
  input: unknown,
): Record<string, unknown> | null {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  return null;
}

/**
 * Connection `approval` policy for MCP connections that mix reads and writes.
 *
 * - Names in `writeTools` ask a person every call (never remembered), and are
 *   denied outright in plan mode — plan mode may research and write a plan,
 *   nothing else.
 * - Everything else (the connection's read tools) runs without a prompt.
 *
 * Match is on the bare tool name because eve qualifies connection tools as
 * `<connection>__<tool>`.
 */
export function writeToolApproval(
  writeTools: readonly string[],
  deps: WriteApprovalDeps = {},
): Approval {
  const writes = new Set(writeTools);
  const planMode = deps.planMode ?? readPlanMode;

  return {
    request: ({ toolName }) => {
      const bare = bareConnectionToolName(toolName);
      if (!writes.has(bare)) return "not-applicable";
      if (planMode()) {
        return {
          type: "denied",
          reason:
            `Plan mode cannot call ${bare}. Write or update a plan with write_project_file, ` +
            "or switch to Agent mode to carry the work out.",
        };
      }
      return "user-approval";
    },
    prompt: ({ input, toolName }) =>
      formatApprovalPrompt({
        toolName,
        input: asInputRecord(input),
      }),
  };
}

const SAFE_READ_PREFIXES = [
  "get_",
  "get-",
  "list_",
  "list-",
  "search_",
  "search-",
  "fetch_",
  "fetch-",
  "read_",
  "read-",
  "find_",
  "find-",
  "inspect_",
  "inspect-",
  "describe_",
  "describe-",
  "retrieve_",
  "retrieve-",
  "show_",
  "show-",
  "check_",
  "check-",
  "view_",
  "view-",
  "count_",
  "count-",
  "lookup_",
  "lookup-",
  "query_",
  "query-",
  "summarize_",
  "summarize-",
  "notion-search",
  "notion-fetch",
  "notion-get",
  "docs_",
  "docs-",
  "resolve_docs",
] as const;

export function isReadOnlyMcpToolName(
  toolName: string,
  extraWriteTools?: ReadonlySet<string>,
): boolean {
  const bare = bareConnectionToolName(toolName);
  const lower = bare.toLowerCase();
  if (extraWriteTools?.has(bare) || extraWriteTools?.has(lower)) {
    return false;
  }
  return SAFE_READ_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/**
 * Fail-closed approval policy for hosted MCP servers whose tool lists evolve
 * upstream: clearly read-only tools run freely, while every write/mutation/send
 * tool requires user approval in Agent mode and is denied in Plan mode.
 */
export function writePrefixApproval(
  extraWriteTools: readonly string[] = [],
  deps: WriteApprovalDeps = {},
): Approval {
  const forcedWrites = new Set(extraWriteTools);
  const planMode = deps.planMode ?? readPlanMode;

  return {
    request: ({ toolName }) => {
      const bare = bareConnectionToolName(toolName);
      if (isReadOnlyMcpToolName(bare, forcedWrites)) return "not-applicable";
      if (planMode()) {
        return {
          type: "denied",
          reason:
            `Plan mode cannot call ${bare}. Write or update a plan with write_project_file, ` +
            "or switch to Agent mode to carry the work out.",
        };
      }
      return "user-approval";
    },
    prompt: ({ input, toolName }) =>
      formatApprovalPrompt({
        toolName,
        input: asInputRecord(input),
      }),
  };
}
