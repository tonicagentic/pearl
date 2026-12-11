/** Pure encode/decode for mobile domain list snapshots (no FileSystem). */

export const DOMAIN_SNAPSHOT_VERSION = 1 as const;

export type DomainSnapshotKind =
  | "projects"
  | "goals"
  | "tasks"
  | "notes"
  | "library"
  | "automations"
  | "wiki"
  | "financesAccounts"
  | "feed";

export type DomainSnapshot<T> = {
  readonly version: typeof DOMAIN_SNAPSHOT_VERSION;
  readonly fetchedAt: string;
  readonly items: readonly T[];
};

export type DomainValueSnapshot<T> = {
  readonly version: typeof DOMAIN_SNAPSHOT_VERSION;
  readonly fetchedAt: string;
  readonly data: T;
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

export function serializeDomainValueSnapshot<T>(
  data: T,
  fetchedAt: string = new Date().toISOString(),
): string {
  return JSON.stringify({
    version: DOMAIN_SNAPSHOT_VERSION,
    fetchedAt,
    data,
  } satisfies DomainValueSnapshot<T>);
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

/** Parse either a v1 array snapshot (`items`) or object snapshot (`data`). */
export function parseDomainValueSnapshot<T>(
  raw: string,
): DomainValueSnapshot<T> | null {
  try {
    const parsed = JSON.parse(raw) as {
      readonly version?: unknown;
      readonly fetchedAt?: unknown;
      readonly data?: unknown;
      readonly items?: unknown;
    };
    if (parsed.version !== DOMAIN_SNAPSHOT_VERSION) return null;
    if (typeof parsed.fetchedAt !== "string" || !parsed.fetchedAt) return null;
    if ("data" in parsed && parsed.data !== undefined) {
      return {
        version: DOMAIN_SNAPSHOT_VERSION,
        fetchedAt: parsed.fetchedAt,
        data: parsed.data as T,
      };
    }
    if (Array.isArray(parsed.items)) {
      return {
        version: DOMAIN_SNAPSHOT_VERSION,
        fetchedAt: parsed.fetchedAt,
        data: parsed.items as unknown as T,
      };
    }
    return null;
  } catch {
    return null;
  }
}
