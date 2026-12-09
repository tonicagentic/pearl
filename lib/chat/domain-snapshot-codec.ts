/** Pure encode/decode for mobile domain list snapshots (no FileSystem). */

export const DOMAIN_SNAPSHOT_VERSION = 1 as const;

export type DomainSnapshotKind = "projects" | "goals";

export type DomainSnapshot<T> = {
  readonly version: typeof DOMAIN_SNAPSHOT_VERSION;
  readonly fetchedAt: string;
  readonly items: readonly T[];
};

/** Build the JSON body written to disk. */
export function buildDomainSnapshot<T>(
  items: readonly T[],
  fetchedAt: string = new Date().toISOString(),
): DomainSnapshot<T> {
  return {
    version: DOMAIN_SNAPSHOT_VERSION,
    fetchedAt,
    items,
  };
}

export function serializeDomainSnapshot<T>(
  items: readonly T[],
  fetchedAt?: string,
): string {
  return JSON.stringify(buildDomainSnapshot(items, fetchedAt));
}

/** Parse a snapshot file; returns null when shape/version is wrong. */
export function parseDomainSnapshot<T>(raw: string): DomainSnapshot<T> | null {
  try {
    const parsed = JSON.parse(raw) as {
      readonly version?: unknown;
      readonly fetchedAt?: unknown;
      readonly items?: unknown;
    };
    if (parsed.version !== DOMAIN_SNAPSHOT_VERSION) return null;
    if (typeof parsed.fetchedAt !== "string" || !parsed.fetchedAt) return null;
    if (!Array.isArray(parsed.items)) return null;
    return {
      version: DOMAIN_SNAPSHOT_VERSION,
      fetchedAt: parsed.fetchedAt,
      items: parsed.items as readonly T[],
    };
  } catch {
    return null;
  }
}
