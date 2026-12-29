import { and, eq, inArray, sql } from "drizzle-orm";

import {
  markUsageEventsIngested,
  listPendingIngestEvents,
} from "@/lib/billing/accounts";
import { metronomeInvoiceCents } from "@/lib/billing/ledger";
import {
  ingestUsageEvents,
  type MetronomeIngestEvent,
} from "@/lib/billing/metronome";
import { MICROS_PER_CENT, microsToUsd } from "@/lib/billing/provider-pricing";
import { db } from "@/lib/db/client";
import { billingAccount, usageEvent } from "@/lib/db/schema";

async function spentBeforeEvent(input: {
  readonly userId: string;
  readonly periodStart: Date;
  readonly createdAt: Date;
  readonly eventId: string;
}): Promise<number> {
  const [row] = await db
    .select({
      totalMicros: sql<number>`coalesce(sum(
        case
          when ${usageEvent.costMicros} > 0 then ${usageEvent.costMicros}
          else ${usageEvent.costCents} * 10000
        end
      ), 0)`,
    })
    .from(usageEvent)
    .where(
      and(
        eq(usageEvent.userId, input.userId),
        eq(usageEvent.periodStart, input.periodStart),
        sql`(${usageEvent.createdAt}, ${usageEvent.id}) < (${input.createdAt}, ${input.eventId})`,
      ),
    );
  const micros = Number(row?.totalMicros ?? 0);
  if (!Number.isFinite(micros) || micros <= 0) return 0;
  return Math.ceil(micros / 10_000);
}

/**
 * Replay billable usage rows that never got `ingestedAt` (Metronome outage,
 * missing customer at write time, etc.). Idempotent via transaction_id =
 * ledger idempotencyKey.
 */
export async function replayPendingMetronomeIngest(limit = 100): Promise<{
  readonly pending: number;
  readonly ingested: number;
  readonly skipped: number;
}> {
  const pending = await listPendingIngestEvents(limit);
  if (pending.length === 0) {
    return { pending: 0, ingested: 0, skipped: 0 };
  }

  const userIds = [...new Set(pending.map((row) => row.userId))];
  const accounts = await db
    .select({
      userId: billingAccount.userId,
      metronomeCustomerId: billingAccount.metronomeCustomerId,
      usageCapCents: billingAccount.usageCapCents,
      prepaidCreditCents: billingAccount.prepaidCreditCents,
    })
    .from(billingAccount)
    .where(inArray(billingAccount.userId, userIds));

  const accountByUser = new Map(
    accounts.map((row) => [row.userId, row] as const),
  );

  const events: MetronomeIngestEvent[] = [];
  const eventIds: string[] = [];
  const prepaidCoveredIds: string[] = [];
  let skipped = 0;

  for (const row of pending) {
    const account = accountByUser.get(row.userId);
    const customerId = account?.metronomeCustomerId;
    if (!customerId || !account) {
      skipped += 1;
      continue;
    }
    const spentBeforeCents = await spentBeforeEvent({
      userId: row.userId,
      periodStart: row.periodStart,
      createdAt: row.createdAt,
      eventId: row.id,
    });
    const invoiceCents = metronomeInvoiceCents({
      spentBeforeCents,
      eventCents: row.costCents,
      usageCapCents: account.usageCapCents,
      prepaidCreditCents: account.prepaidCreditCents,
    });
    if (invoiceCents <= 0) {
      prepaidCoveredIds.push(row.id);
      continue;
    }
    const invoiceMicros =
      invoiceCents === row.costCents
        ? row.costMicros
        : Math.round(invoiceCents * MICROS_PER_CENT);
    events.push({
      transaction_id: row.idempotencyKey,
      customer_id: customerId,
      event_type: "pearl_usage",
      timestamp: row.createdAt.toISOString(),
      properties: {
        source: row.source,
        cost_cents: invoiceCents,
        cost_micros: invoiceMicros,
        cost_usd: microsToUsd(invoiceMicros),
        ...(row.metadata ?? {}),
      },
    });
    eventIds.push(row.id);
  }

  if (prepaidCoveredIds.length > 0) {
    await markUsageEventsIngested(prepaidCoveredIds);
  }

  if (events.length === 0) {
    return {
      pending: pending.length,
      ingested: prepaidCoveredIds.length,
      skipped,
    };
  }

  const ok = await ingestUsageEvents(events);
  if (!ok) {
    return {
      pending: pending.length,
      ingested: prepaidCoveredIds.length,
      skipped,
    };
  }

  await markUsageEventsIngested(eventIds);
  return {
    pending: pending.length,
    ingested: eventIds.length + prepaidCoveredIds.length,
    skipped,
  };
}
