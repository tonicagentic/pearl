import { scrubSecrets } from "@/lib/workbench/approvals";
import type { MacGrant } from "./contract.ts";
import {
  cancelMacOperations, consumeMacOperation, liveMacGrant, queueMacOperation, readMacOperation,
  type MacOperation,
} from "./store.ts";

export type MacToolOutput = Record<string, unknown> & {
  status: string;
  operationId?: string;
  screenshot?: string;
};

export const MAC_INLINE_WAIT_MS = 45_000;

function scrub(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return scrubSecrets(value);
  if (depth > 12 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(item => scrub(item, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrub(item, depth + 1)]));
}

export function pendingMacOutput(id: string): MacToolOutput {
  return {
    status: "pending", operationId: id,
    note: "The Mac is still working or waiting for the user's approval. Call mac_wait with this operationId. Do not repeat the operation.",
  };
}

/** Convert a settled operation into the public tool result. */
export async function settleMacOutput(operation: MacOperation, vision: boolean): Promise<MacToolOutput> {
  if (operation.status === "queued" || operation.status === "claimed") return pendingMacOutput(operation.id);
  if (operation.status === "cancelled") {
    return { status: "cancelled", error: "The Mac operation was cancelled." };
  }
  await consumeMacOperation(operation.id);
  const result = scrub(operation.result ?? {}) as Record<string, unknown>;
  const { screenshot: _ignored, operationId: _id, ...rest } = result;
  const status = typeof rest.status === "string" ? rest.status : "ok";
  const output: MacToolOutput = { ...rest, status };
  if (operation.hasImage) {
    if (vision) output.screenshot = operation.id;
    else output.screenshotNote = "This model cannot view screenshots. Use the accessibility elements instead.";
  }
  return output;
}

export async function dispatchMacOperation(args: {
  userId: string; grantId: string; sessionId: string; turnId: string; callId: string;
  tool: string; input: Record<string, unknown>; signal: AbortSignal; vision: boolean;
  waitMs?: number;
}): Promise<MacToolOutput> {
  const grant: MacGrant | null = await liveMacGrant(args.userId, args.grantId, args.sessionId, args.turnId);
  if (!grant) return { status: "error", error: "This Mac access ended for this turn. Ask the user to send again from the Mac." };
  let operation = await queueMacOperation({
    userId: args.userId, grant, sessionId: args.sessionId, turnId: args.turnId,
    callId: args.callId, tool: args.tool, input: { ...args.input, workingFolder: grant.workingFolder },
  });
  const deadline = Date.now() + (args.waitMs ?? MAC_INLINE_WAIT_MS);
  let delay = 80;
  while (operation.status === "queued" || operation.status === "claimed") {
    if (args.signal.aborted) {
      await cancelMacOperations(args.userId, { operationId: operation.id });
      return { status: "cancelled", error: "The Mac operation was cancelled." };
    }
    if (Date.now() >= deadline) return pendingMacOutput(operation.id);
    await new Promise(resolve => setTimeout(resolve, delay));
    delay = Math.min(400, Math.round(delay * 1.4));
    const next = await readMacOperation(args.userId, args.sessionId, operation.id);
    if (!next) return { status: "error", error: "The Mac operation expired." };
    operation = next;
  }
  return settleMacOutput(operation, args.vision);
}

export { modelSeesImages } from "./contract.ts";
