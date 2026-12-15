import { and, eq, lt } from "drizzle-orm";

import { recordUsage, sandboxCostCents } from "@/lib/billing/ledger";
import { db, isDatabaseConfigured } from "@/lib/db/client";
import { sandboxOpen } from "@/lib/db/schema";

/** Close and bill sandboxes whose stop hook never fired. */
const SANDBOX_OPEN_MAX_AGE_MS = 6 * 60 * 60 * 1000;

type OpenEntry = {
  readonly userId: string;
  readonly openedAt: number;
  readonly billableUntil?: Date;
  readonly vcpus: number;
  readonly label: string;
};

/** Process-local cache; durable rows live in `sandbox_open`. */
const openByKey = new Map<string, OpenEntry>();

function keyFor(sandboxId: string): string {
  return sandboxId;
}

/**
 * Call when a billable sandbox becomes active. Idempotent per sandboxId.
 * Named VMs can resume under the same ID on another worker. Use the durable
 * row as the sole source of truth for those lifetimes.
 */
export async function noteSandboxOpened(input: {
  readonly sandboxId: string;
  readonly userId: string;
  readonly vcpus?: number;
  readonly label?: string;
  readonly billableUntil?: Date;
}): Promise<void> {
  if (!input.sandboxId || !input.userId) {
    return;
  }
  const key = keyFor(input.sandboxId);
  if (openByKey.has(key)) {
    return;
  }
  const entry: OpenEntry = {
    userId: input.userId,
    openedAt: Date.now(),
    billableUntil: input.billableUntil,
    vcpus: input.vcpus ?? 2,
    label: input.label ?? "sandbox",
  };
  if (!input.billableUntil || !isDatabaseConfigured()) openByKey.set(key, entry);

  await persistOpen(key, entry).catch((error) => {
    if (input.billableUntil) throw error;
    console.error("[billing/sandbox-meter] persist open", error);
  });
}

async function persistOpen(sandboxId: string, entry: OpenEntry): Promise<void> {
  if (!isDatabaseConfigured()) return;
  await db
    .insert(sandboxOpen)
    .values({
      sandboxId,
      userId: entry.userId,
      openedAt: new Date(entry.openedAt),
      billableUntil: entry.billableUntil,
      vcpus: entry.vcpus,
      label: entry.label,
    })
    .onConflictDoNothing();
}

/**
 * Call when a sandbox stops. Records duration-based cost once.
 */
export async function noteSandboxStopped(input: {
  readonly sandboxId: string;
  readonly expectedOpenedAt?: Date;
}): Promise<void> {
  const key = keyFor(input.sandboxId);
  let entry = openByKey.get(key) ?? null;
  if (entry && input.expectedOpenedAt && entry.openedAt !== input.expectedOpenedAt.getTime()) return;
  openByKey.delete(key);

  if (!entry) {
    entry = await loadPersistedOpen(key, input.expectedOpenedAt);
  } else {
    await deletePersistedOpen(key);
  }

  if (!entry) {
    return;
  }

  // Resume and reconciliation may run hours after the VM timed out.
  const end = Math.min(Date.now(), entry.billableUntil?.getTime() ?? Infinity);
  const durationMs = Math.max(0, end - entry.openedAt);
  const costCents = sandboxCostCents({
    vcpus: entry.vcpus,
    durationMs,
  });

  if (costCents <= 0) {
    return;
  }

  try {
    await recordUsage({
      idempotencyKey: `sandbox:${input.sandboxId}:stop:${entry.openedAt}`,
      userId: entry.userId,
      source: "sandbox",
      costCents,
      metadata: {
        sandboxId: input.sandboxId,
        vcpus: entry.vcpus,
        durationMs,
        label: entry.label,
      },
    });
  } catch (error) {
    console.error("[billing/sandbox-meter] record", error);
  }
}

async function loadPersistedOpen(sandboxId: string, expectedOpenedAt?: Date): Promise<OpenEntry | null> {
  if (!isDatabaseConfigured()) return null;
  try {
    // Claim only the lifetime observed by the reconciler, never a new one
    // that resumed under the same name while the cron job was running.
    const [row] = await db.delete(sandboxOpen)
      .where(and(
        eq(sandboxOpen.sandboxId, sandboxId),
        expectedOpenedAt ? eq(sandboxOpen.openedAt, expectedOpenedAt) : undefined,
      ))
      .returning();
    if (!row) return null;
    return {
      userId: row.userId,
      openedAt: row.openedAt.getTime(),
      billableUntil: row.billableUntil ?? undefined,
      vcpus: row.vcpus,
      label: row.label,
    };
  } catch (error) {
    console.error("[billing/sandbox-meter] load open", error);
    return null;
  }
}

async function deletePersistedOpen(sandboxId: string): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    await db.delete(sandboxOpen).where(eq(sandboxOpen.sandboxId, sandboxId));
  } catch (error) {
    console.error("[billing/sandbox-meter] delete open", error);
  }
}

/**
 * Bill and clear `sandbox_open` rows older than maxAgeMs (default 6h).
 * Covers stop hooks that never ran across instances / crashes.
 */
export async function reconcileAgedOpenSandboxes(
  maxAgeMs: number = SANDBOX_OPEN_MAX_AGE_MS,
): Promise<{ readonly closed: number }> {
  if (!isDatabaseConfigured()) return { closed: 0 };

  const cutoff = new Date(Date.now() - maxAgeMs);
  const aged = await db
    .select({ sandboxId: sandboxOpen.sandboxId, openedAt: sandboxOpen.openedAt })
    .from(sandboxOpen)
    .where(lt(sandboxOpen.openedAt, cutoff));

  let closed = 0;
  for (const row of aged) {
    try {
      await noteSandboxStopped({ sandboxId: row.sandboxId, expectedOpenedAt: row.openedAt });
      closed += 1;
    } catch (error) {
      console.error(
        "[billing/sandbox-meter] reconcile aged",
        row.sandboxId,
        error,
      );
    }
  }
  return { closed };
}
