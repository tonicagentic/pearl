import { and, eq } from "drizzle-orm";

import { db, isDatabaseConfigured } from "@/lib/db/client";
import { codeRelease } from "@/lib/db/schema";

export type ReleaseRecord = {
  readonly id: string;
  readonly status: string;
  readonly payload: Record<string, unknown>;
};

export function releaseClaimDecision(status: string | null, retry = false): "start" | "reuse" | "blocked" {
  if (!status || status === "needs_workflow" || (status === "failed" && retry)) return "start";
  if (status === "starting" || status === "running" || status === "published") return "reuse";
  return "blocked";
}

/** One release per user, repository, commit and target. A failed attempt stays until retry is explicit. */
export async function claimRelease(input: {
  readonly userId: string;
  readonly chatId: string;
  readonly dedupeKey: string;
  readonly retry?: boolean;
}): Promise<{ readonly action: "start" | "reuse" | "blocked"; readonly record: ReleaseRecord | null }> {
  if (!isDatabaseConfigured()) return { action: "start", record: null };
  const existing = await db.select().from(codeRelease).where(and(
    eq(codeRelease.userId, input.userId), eq(codeRelease.dedupeKey, input.dedupeKey),
  )).limit(1);
  const row = existing[0];
  const decision = releaseClaimDecision(row?.status ?? null, input.retry);
  if (!row && decision === "start") {
    const inserted = await db.insert(codeRelease).values({
      userId: input.userId, chatId: input.chatId, dedupeKey: input.dedupeKey, status: "starting",
    }).returning();
    const created = inserted[0];
    return created
      ? { action: "start", record: { id: created.id, status: created.status, payload: created.payload } }
      : { action: "blocked", record: null };
  }
  if (decision === "start") {
    await db.update(codeRelease).set({ status: "starting", updatedAt: new Date() }).where(eq(codeRelease.id, row.id));
    return { action: "start", record: { id: row.id, status: "starting", payload: row.payload } };
  }
  return {
    action: decision,
    record: { id: row.id, status: row.status, payload: row.payload },
  };
}

export async function saveRelease(id: string, status: string, payload: Record<string, unknown>) {
  if (!isDatabaseConfigured()) return;
  await db.update(codeRelease).set({ status, payload, updatedAt: new Date() }).where(eq(codeRelease.id, id));
}
