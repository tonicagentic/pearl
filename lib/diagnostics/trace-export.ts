import { createHash, randomUUID } from "node:crypto";
import { and, eq, gte, lt, sql } from "drizzle-orm";

import { db } from "@/lib/db/client";
import {
  chat,
  chatEvent,
  diagnosticsDailyReview,
  userDiagnosticsSettings,
} from "@/lib/db/schema";
import {
  getDiagnosticsSettings,
  type DiagnosticsSettings,
} from "@/lib/diagnostics/settings-store";

type StreamEvent = {
  readonly type?: string;
  readonly data?: unknown;
  readonly scope?: { readonly turnId?: string };
  readonly meta?: { readonly at?: string };
};

export type IndexedStreamEvent = {
  readonly eventIndex: number;
  readonly event: StreamEvent;
};

type CanonicalTurnTrace = {
  readonly traceId: string;
  readonly userKey: string;
  readonly chatKey: string;
  readonly turnKey: string;
  readonly turnOutcome: string | null;
  readonly settledAt: string | null;
  readonly model: {
    readonly costUsd: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
  };
  readonly tools: readonly {
    readonly name: string | null;
    readonly outcome: string | null;
  }[];
  readonly text?: {
    readonly userMessage?: string;
    readonly assistantPreview?: string;
  };
};

function diagnosticsSalt(): string {
  return process.env.DIAGNOSTICS_HASH_SALT?.trim() || "pearl-diagnostics";
}

function hashKey(value: string): string {
  return createHash("sha256")
    .update(`${diagnosticsSalt()}:${value}`)
    .digest("hex")
    .slice(0, 24);
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function redactText(value: string): string {
  return value
    .replace(/bearer\s+[a-z0-9._-]+/gi, "bearer [redacted]")
    .replace(/ghp_[a-z0-9]{20,}/gi, "[redacted-gh-token]")
    .replace(/(?:api[_-]?key|secret|password)\s*[:=]\s*\S+/gi, "[redacted-secret]");
}

export function projectTurnTrace(input: {
  readonly userId: string;
  readonly chatId: string;
  readonly turnId: string;
  readonly events: readonly IndexedStreamEvent[];
  readonly includeConversationContent: boolean;
}): CanonicalTurnTrace {
  const turnEvents = input.events
    .filter(
      ({ eventIndex, event }) =>
        eventIndex >= 0 &&
        (asString(event.scope?.turnId) ??
          asString(asRecord(event.data).turnId)) ===
          input.turnId,
    )
    .map(({ event }) => event);
  let turnOutcome: string | null = null;
  let settledAt: string | null = null;
  let modelCost = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let userMessage: string | undefined;
  let assistantPreview: string | undefined;
  const tools: Array<{ name: string | null; outcome: string | null }> = [];

  for (const event of turnEvents) {
    if (event.type === "turn.settled") {
      turnOutcome = asString(asRecord(event.data).outcome);
      settledAt = asString(event.meta?.at);
    }
    if (event.type === "usage.recorded") {
      const data = asRecord(event.data);
      const usage = asRecord(data.usage);
      modelCost += asNumber(usage?.costUsd);
      inputTokens += asNumber(usage?.inputTokens);
      outputTokens += asNumber(usage?.outputTokens);
    }
    if (event.type === "call.settled") {
      tools.push({
        name:
          asString(asRecord(asRecord(event.data).capability).name) ??
          asString(asRecord(event.data).name),
        outcome: asString(asRecord(event.data).outcome),
      });
    }
    if (input.includeConversationContent && event.type === "delivery.consumed") {
      const maybeMessage = asString(asRecord(event.data).message);
      if (maybeMessage && !userMessage) userMessage = redactText(maybeMessage);
    }
    if (input.includeConversationContent && event.type === "content.delta") {
      const delta = asString(asRecord(event.data).delta);
      if (delta) {
        assistantPreview = redactText(`${assistantPreview ?? ""}${delta}`).slice(
          0,
          500,
        );
      }
    }
  }

  const userKey = hashKey(input.userId);
  const chatKey = hashKey(input.chatId);
  const turnKey = hashKey(input.turnId);
  return {
    traceId: hashKey(`${input.userId}:${input.chatId}:${input.turnId}`),
    userKey,
    chatKey,
    turnKey,
    turnOutcome,
    settledAt,
    model: { costUsd: modelCost, inputTokens, outputTokens },
    tools,
    ...((userMessage || assistantPreview) && input.includeConversationContent
      ? { text: { ...(userMessage ? { userMessage } : {}), ...(assistantPreview ? { assistantPreview } : {}) } }
      : {}),
  };
}

async function exportPostHog(trace: CanonicalTurnTrace): Promise<void> {
  const apiKey = process.env.POSTHOG_PROJECT_API_KEY?.trim();
  if (!apiKey) return;
  const host = process.env.POSTHOG_HOST?.trim() || "https://app.posthog.com";
  await fetch(`${host.replace(/\/$/, "")}/capture/`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: apiKey,
      event: "pearl_trace_turn_settled",
      distinct_id: trace.userKey,
      properties: trace,
      timestamp: trace.settledAt ?? undefined,
    }),
  }).catch(() => {});
}

async function exportBraintrust(trace: CanonicalTurnTrace): Promise<void> {
  const apiKey = process.env.BRAINTRUST_API_KEY?.trim();
  const url = process.env.BRAINTRUST_TRACE_URL?.trim();
  if (!apiKey || !url) return;
  await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      id: trace.traceId,
      user_id: trace.userKey,
      metadata: trace,
    }),
  }).catch(() => {});
}

export async function exportDiagnosticsForSettledTurns(input: {
  readonly userId: string;
  readonly chatId: string;
  readonly events: readonly IndexedStreamEvent[];
}): Promise<void> {
  const settings = await getDiagnosticsSettings(input.userId);
  if (!settings.shareDiagnostics) return;
  if (settings.excludedChatIds.includes(input.chatId)) return;

  const settledTurns = new Set<string>();
  for (const row of input.events) {
    if (row.eventIndex < 0 || row.event.type !== "turn.settled") continue;
    const turnId =
      asString(row.event.scope?.turnId) ??
      asString(asRecord(row.event.data).turnId);
    if (turnId) settledTurns.add(turnId);
  }
  if (settledTurns.size === 0) return;

  for (const turnId of settledTurns) {
    const trace = projectTurnTrace({
      userId: input.userId,
      chatId: input.chatId,
      turnId,
      events: input.events,
      includeConversationContent: settings.includeConversationContent,
    });
    await Promise.all([exportPostHog(trace), exportBraintrust(trace)]);
  }
}

export async function runPrivateDiagnosticsDailyReview(
  dayStart = new Date(new Date().toISOString().slice(0, 10)),
): Promise<{ reviewedUsers: number; created: number }> {
  const dayEnd = new Date(dayStart);
  dayEnd.setUTCDate(dayStart.getUTCDate() + 1);

  const users = await db
    .select({
      userId: userDiagnosticsSettings.userId,
      excludedChatIds: userDiagnosticsSettings.excludedChatIds,
    })
    .from(userDiagnosticsSettings)
    .where(eq(userDiagnosticsSettings.privateDailyReview, true));

  let created = 0;
  for (const row of users) {
    const excluded = row.excludedChatIds ?? [];
    const baseWhere = and(
      eq(chat.userId, row.userId),
      gte(chatEvent.createdAt, dayStart),
      lt(chatEvent.createdAt, dayEnd),
    );
    const summaryRows = await db
      .select({
        type: sql<string>`coalesce(${chatEvent.event} ->> 'type', '')`,
        count: sql<number>`count(*)::int`,
      })
      .from(chatEvent)
      .innerJoin(chat, eq(chat.id, chatEvent.chatId))
      .where(
        excluded.length > 0
          ? and(baseWhere, sql`${chatEvent.chatId} <> all(${excluded})`)
          : baseWhere,
      )
      .groupBy(sql`coalesce(${chatEvent.event} ->> 'type', '')`);

    const summary = {
      generatedAt: new Date().toISOString(),
      eventCounts: Object.fromEntries(summaryRows.map((item) => [item.type, item.count])),
      notes: [
        "Private daily diagnostics summary from your own chats.",
        "No external sharing required.",
      ],
    };

    await db
      .insert(diagnosticsDailyReview)
      .values({
        id: randomUUID(),
        userId: row.userId,
        day: dayStart.toISOString().slice(0, 10),
        summary,
      })
      .onConflictDoUpdate({
        target: [diagnosticsDailyReview.userId, diagnosticsDailyReview.day],
        set: { summary, createdAt: new Date() },
      });
    created += 1;
  }
  return { reviewedUsers: users.length, created };
}
