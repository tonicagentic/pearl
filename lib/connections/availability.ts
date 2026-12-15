import type { ConnectionState } from "./catalog";

/** Connect is allowed for configured connectors, including transient verify failures. */
export function canStartConnectionAuthorization(
  status: ConnectionState | null | undefined,
): boolean {
  return (
    status === "available" ||
    status === "not-connected" ||
    status === "unknown"
  );
}
