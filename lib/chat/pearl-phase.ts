import type { PearlPhase } from "../pearl-character/config.ts";

/** Built-in specialists still belong to Pearl; private agents have their own identity. */
export function isPearlChat(
  customAgent: { readonly id: string } | null | undefined,
  remoteAgentId: string | null,
): boolean {
  return !customAgent && !remoteAgentId;
}

/** A restored run can think, but only a local reply may trigger a nod. */
export function pearlPhase(
  status: string | undefined,
  painted: boolean,
  live: boolean,
): PearlPhase {
  if (status === "running" && !painted) return "thinking";
  if (live && painted && (status === "running" || status === "complete")) {
    return "answering";
  }
  return "idle";
}
