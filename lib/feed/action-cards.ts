import { and, asc, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";

import { db } from "@/lib/db/client";
import {
  feedActionCard,
  type FeedActionCard,
  type FeedActionSource,
  type FeedActionStatus,
} from "@/lib/db/schema";
import { listDueReminders } from "@/lib/reminders/due-reminders";

export type FeedActionCardInput = {
  readonly source: FeedActionSource;
  readonly title: string;
  readonly summary?: string | null;
  readonly ctaLabel: string;
  readonly prompt: string;
  readonly payloadJson?: Record<string, unknown>;
  readonly scheduledFor?: Date | null;
  readonly expiresAt?: Date | null;
  readonly chatId?: string | null;
  readonly dedupeKey: string;
};

const ACTIVE_STATUSES: FeedActionStatus[] = ["pending", "snoozed", "running"];

export async function listActiveActionCards(
  userId: string,
): Promise<readonly FeedActionCard[]> {
  const now = new Date();
  return db
    .select()
    .from(feedActionCard)
    .where(
      and(
        eq(feedActionCard.userId, userId),
        inArray(feedActionCard.status, ACTIVE_STATUSES),
        or(
          isNull(feedActionCard.expiresAt),
          sql`${feedActionCard.expiresAt} > ${now}`,
        ),
        or(
          isNull(feedActionCard.scheduledFor),
          lte(feedActionCard.scheduledFor, now),
          eq(feedActionCard.status, "snoozed"),
        ),
      ),
    )
    .orderBy(
      asc(feedActionCard.scheduledFor),
      desc(feedActionCard.createdAt),
    );
}

export async function getActionCard(
  userId: string,
  id: string,
): Promise<FeedActionCard | null> {
  const [row] = await db
    .select()
    .from(feedActionCard)
    .where(and(eq(feedActionCard.userId, userId), eq(feedActionCard.id, id)))
    .limit(1);
  return row ?? null;
}

/**
 * Upsert by (userId, dedupeKey). Re-activates dismissed/done cards when the
 * signal is still relevant so the Feed stays current without duplicates.
 */
export async function upsertActionCard(
  userId: string,
  input: FeedActionCardInput,
): Promise<FeedActionCard> {
  const now = new Date();
  const [existing] = await db
    .select()
    .from(feedActionCard)
    .where(
      and(
        eq(feedActionCard.userId, userId),
        eq(feedActionCard.dedupeKey, input.dedupeKey),
      ),
    )
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(feedActionCard)
      .set({
        source: input.source,
        title: input.title,
        summary: input.summary ?? null,
        ctaLabel: input.ctaLabel,
        prompt: input.prompt,
        payloadJson: input.payloadJson ?? {},
        scheduledFor: input.scheduledFor ?? null,
        expiresAt: input.expiresAt ?? null,
        chatId: input.chatId ?? existing.chatId,
        status:
          existing.status === "dismissed" || existing.status === "done"
            ? "pending"
            : existing.status,
        updatedAt: now,
      })
      .where(eq(feedActionCard.id, existing.id))
      .returning();
    return updated!;
  }

  const [created] = await db
    .insert(feedActionCard)
    .values({
      userId,
      source: input.source,
      title: input.title,
      summary: input.summary ?? null,
      ctaLabel: input.ctaLabel,
      prompt: input.prompt,
      payloadJson: input.payloadJson ?? {},
      scheduledFor: input.scheduledFor ?? null,
      expiresAt: input.expiresAt ?? null,
      chatId: input.chatId ?? null,
      dedupeKey: input.dedupeKey,
      status: "pending",
    })
    .returning();
  return created!;
}

export async function patchActionCard(
  userId: string,
  id: string,
  patch: {
    readonly status?: FeedActionStatus;
    readonly scheduledFor?: Date | null;
    readonly chatId?: string | null;
  },
): Promise<FeedActionCard | null> {
  const existing = await getActionCard(userId, id);
  if (!existing) return null;

  const [updated] = await db
    .update(feedActionCard)
    .set({
      status: patch.status ?? existing.status,
      scheduledFor:
        patch.scheduledFor === undefined
          ? existing.scheduledFor
          : patch.scheduledFor,
      chatId: patch.chatId === undefined ? existing.chatId : patch.chatId,
      updatedAt: new Date(),
    })
    .where(eq(feedActionCard.id, id))
    .returning();
  return updated ?? null;
}

/**
 * Convert due reminders into deduplicated Action Cards. Safe to call on every
 * Feed load — upserts by reminder id.
 */
export async function syncReminderActionCards(
  userId: string,
): Promise<number> {
  const { items: due } = await listDueReminders(userId);
  let count = 0;
  for (const reminder of due) {
    const urgencyLabel =
      reminder.urgency === "overdue"
        ? "Overdue"
        : reminder.urgency === "today"
          ? "Due today"
          : "Coming up";
    await upsertActionCard(userId, {
      source: "reminder",
      title: reminder.title,
      summary: `${urgencyLabel} · ${reminder.date}`,
      ctaLabel: "Handle",
      prompt: `Help me handle this ${reminder.kind.replaceAll("_", " ")}: ${reminder.title} (${urgencyLabel} on ${reminder.date}).`,
      payloadJson: {
        reminderId: reminder.id,
        kind: reminder.kind,
        href: reminder.href,
      },
      scheduledFor: new Date(`${reminder.date}T12:00:00.000Z`),
      dedupeKey: `reminder:${reminder.id}`,
    });
    count += 1;
  }
  return count;
}

/**
 * Best-effort sync of pending finance bill suggestions into Action Cards.
 * Soft-fails when finance DB is unavailable. Uses withUserDb so RLS app.user_id
 * is set for finance tables.
 */
export async function syncBillSuggestionActionCards(
  userId: string,
): Promise<number> {
  try {
    const { withUserDb } = await import("@/lib/finance/db");
    const { listPendingBillSuggestions } = await import(
      "@/lib/finance/bill-suggestions"
    );
    const suggestions = await withUserDb(userId, () =>
      listPendingBillSuggestions(),
    );
    let count = 0;
    for (const suggestion of suggestions) {
      await upsertActionCard(userId, {
        source: "finance",
        title: suggestion.name,
        summary: `${suggestion.amountLabel} · ${suggestion.cadence} — confirm as a bill?`,
        ctaLabel: "Review bill",
        prompt: `Review this recurring bill suggestion and help me confirm or dismiss it: ${suggestion.name} (${suggestion.amountLabel}, ${suggestion.cadence}). Suggestion id: ${suggestion.id}`,
        payloadJson: { billSuggestionId: suggestion.id },
        dedupeKey: `bill-suggestion:${suggestion.id}`,
      });
      count += 1;
    }
    return count;
  } catch {
    return 0;
  }
}

const SIGNAL_TIMEOUT_MS = 2_500;

async function withSoftTimeout<T>(
  work: Promise<T>,
  fallback: T,
  ms = SIGNAL_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Best-effort unread Gmail signal when the user already has a Gmail grant.
 */
export async function syncGmailSignalActionCards(
  userId: string,
): Promise<number> {
  try {
    const { checkConnectionStatus } = await import(
      "@/lib/connections/status"
    );
    const status = await checkConnectionStatus("gmail", userId);
    if (status.status !== "connected") return 0;

    const { getGmailTokenForMailbox } = await import("@/lib/mail/accounts");
    const { searchGmailThreads } = await import("@/lib/agent/gmail-api");

    const result = await withSoftTimeout(
      (async () => {
        const { token } = await getGmailTokenForMailbox(userId);
        return searchGmailThreads(token, {
          query: "is:unread in:inbox",
          pageSize: 5,
        });
      })(),
      { threads: [] as const },
    );

    const unread = result.threads.length;
    if (unread === 0) return 0;

    const top = result.threads[0];
    const subject =
      top?.messages?.[0]?.subject?.trim() ||
      top?.snippet?.trim() ||
      "Unread mail";
    await upsertActionCard(userId, {
      source: "gmail",
      title:
        unread === 1
          ? `Unread: ${subject}`
          : `${unread} unread emails`,
      summary:
        unread === 1
          ? "New mail in your inbox"
          : `Including “${subject}”`,
      ctaLabel: "Triage inbox",
      prompt:
        unread === 1
          ? `Help me triage this unread email: ${subject}. Summarize and suggest a reply or archive.`
          : `I have ${unread} unread emails in Gmail (top: ${subject}). Help me triage the important ones.`,
      payloadJson: { unreadCount: unread },
      dedupeKey: "gmail:unread-inbox",
      expiresAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
    });
    return 1;
  } catch {
    return 0;
  }
}

/**
 * Best-effort upcoming Calendar signal when the user already has a grant.
 */
export async function syncCalendarSignalActionCards(
  userId: string,
): Promise<number> {
  try {
    const { checkConnectionStatus } = await import(
      "@/lib/connections/status"
    );
    const status = await checkConnectionStatus("calendar", userId);
    if (status.status !== "connected") return 0;

    const { getCalendarUserToken } = await import("@/lib/connections/tokens");
    const { listCalendarEvents } = await import("@/lib/agent/calendar-api");

    const now = new Date();
    const timeMax = new Date(now.getTime() + 36 * 60 * 60 * 1000);
    const events = await withSoftTimeout(
      (async () => {
        const token = await getCalendarUserToken(userId);
        return listCalendarEvents(token, {
          timeMin: now.toISOString(),
          timeMax: timeMax.toISOString(),
          maxResults: 5,
        });
      })(),
      [] as const,
    );

    if (events.length === 0) return 0;
    const next = events[0]!;
    const when = next.start?.trim() || "soon";
    await upsertActionCard(userId, {
      source: "calendar",
      title: next.summary?.trim() || "Upcoming event",
      summary: `Starts ${when}${events.length > 1 ? ` · +${events.length - 1} more` : ""}`,
      ctaLabel: "Prep for event",
      prompt: `Help me prepare for my upcoming calendar event "${next.summary?.trim() || "Untitled"}" starting ${when}. Summarize what I need and any open loops.`,
      payloadJson: {
        eventId: next.id,
        htmlLink: next.htmlLink ?? null,
      },
      dedupeKey: `calendar:next:${next.id}`,
      expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
    });
    return 1;
  } catch {
    return 0;
  }
}

/** Run all proactive generators before returning the Feed. */
export async function refreshProactiveActionCards(
  userId: string,
): Promise<void> {
  await Promise.all([
    syncReminderActionCards(userId),
    syncBillSuggestionActionCards(userId),
    syncGmailSignalActionCards(userId),
    syncCalendarSignalActionCards(userId),
  ]);
}
