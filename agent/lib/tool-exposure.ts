import type { DynamicToolEntry } from "eve/tools";

import { toolsAvailable } from "./lane-state.ts";

/**
 * List a tool directly on its preferred lane and keep it discoverable
 * through eve__search on every other lane.
 */
export function surfaceTool<T extends DynamicToolEntry>(
  tool: T,
  preferred: (hint?: string) => boolean,
): (hint?: string) => T | null {
  const deferred = { ...tool, deferred: true };
  return (hint) => {
    if (!toolsAvailable()) return null;
    return preferred(hint) ? tool : deferred;
  };
}

/** Keep a specialist tool group discoverable outside its own work mode. */
export function deferredTools<T extends Record<string, DynamicToolEntry>>(tools: T): T {
  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [name, { ...tool, deferred: true }]),
  ) as unknown as T;
}
