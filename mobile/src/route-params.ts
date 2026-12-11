/**
 * Shared expo-router search-param helpers for thin `app/` routes.
 * Re-exports `parseSingleParam` so library callers and route screens share one
 * implementation.
 */

import type { ProjectEntryFrom } from "./overview-ui";

export { parseSingleParam } from "@/components/library/library-format";

/** Normalize overview vs drawer entry markers from a search param. */
export function parseEntryFrom(
  raw: string | string[] | undefined,
): ProjectEntryFrom {
  const value =
    typeof raw === "string" ? raw : Array.isArray(raw) ? raw[0] : undefined;
  if (value === "overview" || value === "drawer") return value;
  return undefined;
}
