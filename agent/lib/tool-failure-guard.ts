import { createHash } from "node:crypto";

import type { RetryPolicy } from "@/lib/agent/retry-policy";

export type FailureClass =
  | "network"
  | "timeout"
  | "auth"
  | "rules"
  | "not_found"
  | "interrupted"
  | "unknown";

type Jsonish =
  | null
  | boolean
  | number
  | string
  | Jsonish[]
  | { [key: string]: Jsonish };

function normalizeJson(value: unknown): Jsonish {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string"
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeJson(item));
  }
  if (value && typeof value === "object") {
    const input = value as Record<string, unknown>;
    const entries = Object.keys(input)
      .sort()
      .map((key) => [key, normalizeJson(input[key])] as const);
    return Object.fromEntries(entries);
  }
  return String(value);
}

export function toolInputSignature(input: unknown): string {
  const normalized = JSON.stringify(normalizeJson(input));
  return createHash("sha256").update(normalized).digest("hex");
}

export function classifyFailureClass(input: {
  readonly outcome?: string | null;
  readonly message?: string | null;
  readonly code?: string | null;
  readonly name?: string | null;
}): FailureClass {
  if (input.outcome === "interrupted" || input.outcome === "cancelled") {
    return "interrupted";
  }
  const text = [input.code, input.name, input.message]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (/timed out|timeout|aborted|aborterror/.test(text)) return "timeout";
  if (
    /could not resolve host|network|connection reset|enotfound|econn|unreachable/.test(
      text,
    )
  ) {
    return "network";
  }
  if (/401|403|permission denied|authentication|forbidden|unauthorized/.test(text)) {
    return "auth";
  }
  if (/404|not found|unknown .* id|missing/.test(text)) return "not_found";
  if (
    /protected branch|ruleset|non-fast-forward|rejected|policy|denied by repository rules/.test(
      text,
    )
  ) {
    return "rules";
  }
  return "unknown";
}

export function shouldAllowSameInputRetry(input: {
  readonly policy: RetryPolicy | undefined;
  readonly failureClass: FailureClass;
  readonly priorFailures: number;
}): boolean {
  const { policy, failureClass, priorFailures } = input;
  if (!policy || !policy.idempotent) return false;
  if (failureClass !== "network" && failureClass !== "timeout") return false;
  if (!policy.retryOn.includes(failureClass)) return false;
  return priorFailures < Math.max(policy.maxAttempts - 1, 0);
}
