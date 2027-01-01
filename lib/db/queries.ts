import { createHash, randomUUID } from "node:crypto";
import { isBinaryWorkspacePath } from "@/agent/lib/design-files";
import {
  readPrivateBlobText,
  signedPrivateBlobGetUrl,
} from "@/lib/blob/private";
import { and, asc, desc, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { ClientSessionState, SessionStreamEvent } from "eve/client";
import {
  chatPresence,
  isChatTurnSettledEvent,
  isHydratableSessionEvent,
  isSilentTurnSettlement,
  type ChatPresence,
} from "@/lib/chat/events";
import { displayArchive, mergeTranscript, sourceKey } from "@/lib/chat/transcript";
import { archiveSpokenTurns, useChatArchiveReads } from "@/lib/chat/archive";
import {
  sidebarPresenceEvent,
  sidebarPreviewEvent,
  sidebarWorkingRefreshAt,
  type SidebarPresenceClock,
} from "@/lib/chat/sidebar-presence";
import { readChatArchive } from "@/lib/db/chat-archive";
import {
  attachSessionStarted,
  projectChatWindow,
  HYDRATE_TURN_LIMIT,
  selectTurnAlignedWindow,
  type IndexedSessionEvent,
} from "@/lib/chat/hydration-window";
import type {
  ActiveChat,
  ChatListItem,
  ChatListPage,
  ChatSearchHit,
} from "@/lib/chat/types";
import type { ChatListMode } from "@/lib/chat/shared-client-types";
import type { QuickTurn } from "@/lib/chat/quick-turns";
import {
  spokenTurnsFromRow,
  type SpokenTurn,
} from "@/lib/chat/spoken-turns";
import { createFallbackTitle, DEFAULT_CHAT_TITLE } from "@/lib/chat/title";
import { normalizeWorkMode, type WorkMode } from "@/lib/work-mode";
import {
  chat,
  chatEvent,
  customAgent,
  agentFile,
  agentFileRevision,
  agentAttachment,
  feedActionCard,
  pearlAutomation,
  project,
  projectGoal,
} from "@/lib/db/schema";
import { resolveRecordedModelCost } from "@/lib/billing/provider-pricing";
import {
  decryptUserJson,
  encryptUserJson,
  getOrCreateUserDataKey,
  getUserDataKeyIfPresent,
} from "@/lib/crypto/user-envelope";
import { db } from "@/lib/db/client";
import {
  isAgentMarkBrows,
  isAgentMarkGaze,
  isAgentMarkShape,
  isAgentMarkTalk,
} from "@/lib/custom-agents/mark";
import type { CustomAgentRef } from "@/lib/custom-agents/types";

const CHAT_HISTORY_PAGE_SIZE = 20;
const CHAT_SEARCH_LIMIT = 40;
/** Safety cap on rows read while choosing the recent turn window. */
const CHAT_HYDRATE_EVENT_LIMIT = 2_000;
/** Presence-driving events kept per chat (newest first, then reordered). */
const PRESENCE_EVENTS_PER_CHAT = 64;

function escapeIlikePattern(input: string): string {
  return input.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

function makeSearchSnippet(haystack: string, query: string, max = 88): string {
  const cleaned = haystack
    .replace(/\\[ntr]/g, " ")
    .replace(/[{}\[\]"\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  const lower = cleaned.toLowerCase();
  const q = query.toLowerCase();
  const idx = lower.indexOf(q);
  if (idx < 0) {
    return cleaned.length > max ? `${cleaned.slice(0, max - 1).trimEnd()}…` : cleaned;
  }
  const start = Math.max(0, idx - 24);
  const end = Math.min(cleaned.length, idx + q.length + 48);
  let snippet = cleaned.slice(start, end).trim();
  if (start > 0) snippet = `…${snippet}`;
  if (end < cleaned.length) snippet = `${snippet}…`;
  return snippet.length > max ? `${snippet.slice(0, max - 1).trimEnd()}…` : snippet;
}

function encodeChatCursor(updatedAt: Date, id: string) {
  return `${updatedAt.toISOString()}::${id}`;
}

function decodeChatCursor(cursor: string) {
  const [updatedAtRaw, id] = cursor.split("::");

  if (!updatedAtRaw || !id) {
    return null;
  }

  const updatedAt = new Date(updatedAtRaw);

  if (Number.isNaN(updatedAt.getTime())) {
    return null;
  }

  return { id, updatedAt };
}

export async function listChatsByUser(userId: string): Promise<ChatListItem[]> {
  const page = await listChatsPageByUser(userId);

  return [...page.items];
}

/** First page and the next point where its presence can change without a write. */
export async function listSidebarChatsForUser(userId: string, now: number) {
  const sidebarClock: SidebarPresenceClock = { now, refreshAt: Infinity };
  const page = await listChatsPageByUser(userId, null, { sidebarClock });
  return { page, refreshAt: sidebarClock.refreshAt };
}

export async function listChatsPageByUser(
  userId: string,
  cursor?: string | null,
  options?: {
    readonly builtinSpecialistKey?: string;
    readonly mode?: ChatListMode;
    readonly sidebarClock?: SidebarPresenceClock;
  },
): Promise<ChatListPage> {
  const cursorValue = cursor?.trim();
  const parsedCursor = cursorValue ? decodeChatCursor(cursorValue) : null;
  const specialistKey = options?.builtinSpecialistKey?.trim() || null;
  const mode = options?.mode;
  // Wire names are retained for older clients, but list behavior is unified.
  void mode;
  const rows = await db
    .select({
      id: chat.id,
      title: chat.title,
      updatedAt: chat.updatedAt,
      projectId: chat.projectId,
      remoteAgentId: chat.remoteAgentId,
      lastReadAt: chat.lastReadAt,
      builtinSpecialistKey: chat.builtinSpecialistKey,
      workMode: chat.workMode,
      pendingUserMessage: chat.pendingUserMessage,
      kind: chat.kind,
    })
    .from(chat)
    .where(
      and(
        eq(chat.userId, userId),
        eq(chat.automationHidden, false),
        // Custom-agent + specialist threads live under Agents, not home history.
        isNull(chat.customAgentId),
        specialistKey
          ? eq(chat.builtinSpecialistKey, specialistKey)
          : isNull(chat.builtinSpecialistKey),
        parsedCursor
          ? or(
              lt(chat.updatedAt, parsedCursor.updatedAt),
              and(eq(chat.updatedAt, parsedCursor.updatedAt), lt(chat.id, parsedCursor.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(chat.updatedAt), desc(chat.id))
    .limit(CHAT_HISTORY_PAGE_SIZE + 1);

  const hasMore = rows.length > CHAT_HISTORY_PAGE_SIZE;
  const pageRows = hasMore ? rows.slice(0, CHAT_HISTORY_PAGE_SIZE) : rows;
  const last = pageRows[pageRows.length - 1];
  const chatIds = pageRows.map((row) => row.id);
  const [presenceByChatId, previewByChatId, automationChatIds] =
    await Promise.all([
      presenceByChatIds(
        pageRows.map((row) => ({
          id: row.id,
          lastReadAt: row.lastReadAt,
        })),
        options?.sidebarClock && { compact: true, clock: options.sidebarClock },
      ),
      lastMessagePreviewByChatIds(
        pageRows.map((row) => ({
          id: row.id,
          pendingUserMessage: row.pendingUserMessage,
        })),
        options?.sidebarClock !== undefined,
      ),
      automationChatIdsForUser(userId, chatIds),
    ]);

  return {
    items: pageRows.map((row) => {
      const presence = presenceByChatId.get(row.id) ?? "idle";
      return {
        id: row.id,
        title: row.title,
        updatedAt: row.updatedAt.toISOString(),
        lastReadAt: row.lastReadAt ? row.lastReadAt.toISOString() : null,
        projectId: row.projectId ?? null,
        remoteAgentId: row.remoteAgentId ?? null,
        builtinSpecialistKey: row.builtinSpecialistKey ?? null,
        workMode: row.workMode,
        waitingForInput: presence === "waiting",
        presence,
        mode: "quick",
        lastMessagePreview: previewByChatId.get(row.id) ?? null,
        isAutomation: automationChatIds.has(row.id),
      };
    }),
    nextCursor: hasMore && last ? encodeChatCursor(last.updatedAt, last.id) : null,
  };
}

function cleanPreviewText(raw: string, max = 140): string | null {
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`#>~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  return cleaned.length > max
    ? `${cleaned.slice(0, max - 1).trimEnd()}…`
    : cleaned;
}

function extractEventPreviewText(event: SessionStreamEvent): string | null {
  if (event.type === "content.completed") {
    const data = event.data as {
      readonly kind?: string;
      readonly value?: unknown;
      readonly fallbackText?: string;
    };
    if (data.kind && data.kind !== "text") return null;
    if (typeof data.value === "string") return cleanPreviewText(data.value);
    if (typeof data.fallbackText === "string") {
      return cleanPreviewText(data.fallbackText);
    }
    return null;
  }
  if (event.type === "delivery.consumed") {
    const data = event.data as {
      readonly parts?: ReadonlyArray<{
        readonly type?: string;
        readonly text?: string;
      }>;
    };
    const parts = data.parts ?? [];
    const text = parts
      .filter((part) => part.type === "text" && typeof part.text === "string")
      .map((part) => part.text ?? "")
      .join(" ");
    return cleanPreviewText(text);
  }
  if (event.type === "interaction.opened") {
    const data = event.data as {
      readonly request?: { readonly prompt?: string; readonly title?: string };
    };
    const prompt = data.request?.prompt ?? data.request?.title;
    return typeof prompt === "string" ? cleanPreviewText(prompt) : null;
  }
  return null;
}

/** Batch-extract latest message preview snippet for durable Jobs rows. */
async function lastMessagePreviewByChatIds(
  chats: readonly { readonly id: string; readonly pendingUserMessage: string | null }[],
  compact = false,
): Promise<Map<string, string | null>> {
  const previews = new Map<string, string | null>();
  for (const item of chats) {
    previews.set(
      item.id,
      item.pendingUserMessage ? cleanPreviewText(item.pendingUserMessage) : null,
    );
  }
  if (chats.length === 0) return previews;

  const chatIds = chats.map((item) => item.id);
  const found = new Set<string>();
  if (useChatArchiveReads()) {
    const saved = await db.execute<{ chatId: string; text: string }>(sql`
      select distinct on (v.chat_id) v.chat_id as "chatId", v.fact->>'text' as text
      from chat_archive_display v
      where v.chat_id in (${sql.join(chatIds.map(id => sql`${id}`), sql`, `)})
        and v.fact->>'kind' = 'message' and length(trim(v.fact->>'text')) > 0
      order by v.chat_id, v.occurred_at desc, v.sequence desc
    `);
    for (const { chatId, text } of saved.rows) {
      const clean = cleanPreviewText(text);
      if (!clean) continue;
      previews.set(chatId, clean);
      found.add(chatId);
    }
  }
  const fallbackIds = chatIds.filter(id => !found.has(id));
  if (!fallbackIds.length) return previews;
  const ranked = db.$with("ranked_preview").as(
    db
      .select({
        chatId: chatEvent.chatId,
        event: chatEvent.event,
        ...(compact ? { event: sidebarPreviewEvent.as("event") } : {}),
        eventIndex: chatEvent.eventIndex,
        rn: sql<number>`row_number() over (
          partition by ${chatEvent.chatId}
          order by ${chatEvent.eventIndex} desc
        )`.as("rn"),
      })
      .from(chatEvent)
      .where(
        and(
          inArray(chatEvent.chatId, fallbackIds),
          sql`${chatEvent.event} ->> 'type' in (
            'content.completed',
            'delivery.consumed',
            'interaction.opened'
          )`,
        ),
      ),
  );

  const rows = await db
    .with(ranked)
    .select({
      chatId: ranked.chatId,
      event: ranked.event,
      rn: ranked.rn,
    })
    .from(ranked)
    .where(sql`${ranked.rn} <= 8`)
    .orderBy(asc(ranked.chatId), asc(ranked.rn));

  for (const row of rows) {
    if (found.has(row.chatId)) continue;
    const text = extractEventPreviewText(row.event);
    if (text) {
      previews.set(row.chatId, text);
      found.add(row.chatId);
    }
  }

  return previews;
}

async function automationChatIdsForUser(
  userId: string,
  chatIds: readonly string[],
): Promise<Set<string>> {
  const matched = new Set<string>();
  if (chatIds.length === 0) return matched;

  const [autoRows, feedRows] = await Promise.all([
    db
      .select({ lastChatId: pearlAutomation.lastChatId })
      .from(pearlAutomation)
      .where(
        and(
          eq(pearlAutomation.userId, userId),
          inArray(pearlAutomation.lastChatId, [...chatIds]),
        ),
      ),
    db
      .select({ chatId: feedActionCard.chatId })
      .from(feedActionCard)
      .where(
        and(
          eq(feedActionCard.userId, userId),
          eq(feedActionCard.source, "automation"),
          inArray(feedActionCard.chatId, [...chatIds]),
        ),
      ),
  ]);

  for (const row of autoRows) {
    if (row.lastChatId) matched.add(row.lastChatId);
  }
  for (const row of feedRows) {
    if (row.chatId) matched.add(row.chatId);
  }
  return matched;
}

type PresenceChatRef = {
  readonly id: string;
  readonly lastReadAt: Date | null;
};

/** Batch-compute home-list presence from durable event logs. */
export async function presenceByChatIds(
  chats: readonly PresenceChatRef[],
  options?: { readonly compact: true; readonly clock?: SidebarPresenceClock },
): Promise<Map<string, ChatPresence>> {
  const sidebarClock = options?.clock;
  const presence = new Map<string, ChatPresence>();
  for (const item of chats) presence.set(item.id, "idle");
  if (chats.length === 0) return presence;

  const chatIds = chats.map((item) => item.id);
  const lastReadById = new Map(
    chats.map((item) => [item.id, item.lastReadAt] as const),
  );

  // Mirror keys become more negative over time. Replay them oldest-first
  // before the client transcript, including when no client has synced yet.
  const ranked = db.$with("ranked").as(
    db
      .select({
        chatId: chatEvent.chatId,
        event: chatEvent.event,
        ...(options?.compact ? { event: sidebarPresenceEvent.as("event") } : {}),
        createdAt: chatEvent.createdAt,
        rn: sql<number>`row_number() over (
          partition by ${chatEvent.chatId}
          order by (${chatEvent.eventIndex} >= 0) desc,
                   abs(${chatEvent.eventIndex}::bigint) desc
        )`.as("rn"),
      })
      .from(chatEvent)
      .where(
        and(
          inArray(chatEvent.chatId, [...chatIds]),
          sql`${chatEvent.event} ->> 'type' in (
            'interaction.opened',
            'interaction.settled',
            'turn.started',
            'turn.paused',
            'turn.settled',
            'delivery.consumed',
            'session.ended'
          )`,
        ),
      ),
  );

  const rows = await db
    .with(ranked)
    .select({
      chatId: ranked.chatId,
      event: ranked.event,
      createdAt: ranked.createdAt,
    })
    .from(ranked)
    .where(sql`${ranked.rn} <= ${PRESENCE_EVENTS_PER_CHAT}`)
    .orderBy(asc(ranked.chatId), desc(ranked.rn));

  const eventsByChat = new Map<string, SessionStreamEvent[]>();
  const timesByChat = new Map<string, Date[]>();
  for (const row of rows) {
    const list = eventsByChat.get(row.chatId) ?? [];
    list.push(row.event);
    eventsByChat.set(row.chatId, list);
    const times = timesByChat.get(row.chatId) ?? [];
    times.push(row.createdAt);
    timesByChat.set(row.chatId, times);
  }

  for (const id of chatIds) {
    const events = eventsByChat.get(id) ?? [];
    presence.set(
      id,
      chatPresence(events, {
        lastReadAt: lastReadById.get(id) ?? null,
        eventTimes: timesByChat.get(id),
        now: sidebarClock?.now,
      }),
    );
    if (sidebarClock && presence.get(id) === "working") {
      sidebarClock.refreshAt = Math.min(
        sidebarClock.refreshAt,
        sidebarWorkingRefreshAt(events, timesByChat.get(id)),
      );
    }
  }

  return presence;
}

/**
 * Absolute app-icon badge: how many of the user's chats are parked on
 * presence "waiting" (needs you). Not unread / working.
 */
export async function countWaitingChatsForUser(
  userId: string,
): Promise<number> {
  const rows = await db
    .select({ id: chat.id, lastReadAt: chat.lastReadAt })
    .from(chat)
    .where(and(eq(chat.userId, userId), eq(chat.automationHidden, false)));

  if (rows.length === 0) {
    return 0;
  }

  const presenceById = await presenceByChatIds(
    rows.map((row) => ({ id: row.id, lastReadAt: row.lastReadAt })),
    { compact: true },
  );

  let waiting = 0;
  for (const presence of presenceById.values()) {
    if (presence === "waiting") waiting += 1;
  }
  return waiting;
}

export class InvalidChatDestination extends Error {}

export async function createChat(
  userId: string,
  {
    kind,
    eveSession,
    automationTitle,
    pendingUserMessage,
    projectId,
    businessEntityId,
    goalId,
    builtinSpecialistKey,
    workMode,
  }: {
    readonly kind?: "chat" | "job";
    readonly eveSession?: ClientSessionState | null;
    readonly automationTitle?: string;
    readonly pendingUserMessage?: string;
    readonly projectId?: string | null;
    readonly businessEntityId?: string | null;
    readonly goalId?: string | null;
    readonly builtinSpecialistKey?: string | null;
    readonly workMode?: WorkMode;
  } = {},
) {
  if (projectId != null) {
    const [owned] = await db.select({ id: project.id }).from(project)
      .where(and(eq(project.id, projectId), eq(project.userId, userId)));
    if (!owned) throw new InvalidChatDestination("Unknown project.");
  }
  if (goalId != null) {
    const [owned] = await db.select({ id: projectGoal.id }).from(projectGoal)
      .where(and(eq(projectGoal.id, goalId), eq(projectGoal.userId, userId)));
    if (!owned) throw new InvalidChatDestination("Unknown goal.");
  }
  const pendingMessage = pendingUserMessage?.trim();
  const pendingMessageCreatedAt = pendingMessage ? new Date() : null;
  const specialistKey = builtinSpecialistKey?.trim() || null;
  const specialistTitle =
    !pendingMessage && specialistKey
      ? (await import("@/lib/builtin-specialists/catalog")).builtinSpecialistBySlug(
          specialistKey,
        )?.label
      : null;
  const [row] = await db
    .insert(chat)
    .values({
      id: randomUUID(),
      // User-visible threads are unified as chats. Hidden automation rows keep
      // legacy "job" kind so scheduled-run internals remain compatible.
      kind: automationTitle ? "job" : (kind ?? "chat"),
      eveSession: eveSession ?? null,
      eveOnly: kind !== undefined,
      pendingUserMessage: pendingMessage || null,
      pendingUserMessageCreatedAt: pendingMessageCreatedAt,
      automationHidden: Boolean(automationTitle),
      title: pendingMessage
        ? createFallbackTitle(pendingMessage)
        : (automationTitle ?? specialistTitle ?? DEFAULT_CHAT_TITLE),
      userId,
      projectId: projectId ?? null,
      businessEntityId: businessEntityId ?? null,
      goalId: goalId ?? null,
      builtinSpecialistKey: specialistKey,
      workMode: workMode ?? normalizeWorkMode(specialistKey),
    })
    .returning({
      id: chat.id,
      kind: chat.kind,
      title: chat.title,
      updatedAt: chat.updatedAt,
      projectId: chat.projectId,
      goalId: chat.goalId,
      remoteAgentId: chat.remoteAgentId,
      builtinSpecialistKey: chat.builtinSpecialistKey,
      workMode: chat.workMode,
    });

  if (!row) {
    throw new Error("Failed to create chat.");
  }

  return {
    id: row.id,
    mode: "quick" as const,
    title: row.title,
    updatedAt: row.updatedAt.toISOString(),
    projectId: row.projectId ?? null,
    goalId: row.goalId ?? null,
    remoteAgentId: row.remoteAgentId ?? null,
    builtinSpecialistKey: row.builtinSpecialistKey ?? null,
    workMode: row.workMode,
    waitingForInput: false,
    presence: "idle" as const,
  };
}

/** Stamp the chat as read so home-list unread clears. */
export async function markChatRead({
  chatId,
  userId,
  readAt = new Date(),
}: {
  readonly chatId: string;
  readonly userId: string;
  readonly readAt?: Date;
}): Promise<{ readonly lastReadAt: string } | null> {
  const [row] = await db
    .update(chat)
    .set({ lastReadAt: readAt })
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
    .returning({ lastReadAt: chat.lastReadAt });

  if (!row) return null;
  return { lastReadAt: row.lastReadAt.toISOString() };
}

/** Negative keys are server presence mirrors, never part of the transcript. */
async function nextTranscriptIndex(chatId: string): Promise<number> {
  const [tail] = await db
    .select({ eventIndex: chatEvent.eventIndex })
    .from(chatEvent)
    .where(and(eq(chatEvent.chatId, chatId), gte(chatEvent.eventIndex, 0)))
    .orderBy(desc(chatEvent.eventIndex))
    .limit(1);
  return tail ? tail.eventIndex + 1 : 0;
}

export async function getChatForUser(
  chatId: string,
  userId: string,
): Promise<(ActiveChat & { archiveBefore?: number | null; eveOnly: boolean; kind: "chat" | "job"; workMode: WorkMode }) | null> {
  const [row] = await db
    .select({
      id: chat.id,
      title: chat.title,
      kind: chat.kind,
      eveOnly: chat.eveOnly,
      eveSession: chat.eveSession,
      nextIndex: sql<number>`coalesce((select max(e.event_index) + 1 from chat_event e
        where e.chat_id = ${chat.id} and e.event_index >= 0), 0)`,
      pendingUserMessage: chat.pendingUserMessage,
      pendingUserMessageCreatedAt: chat.pendingUserMessageCreatedAt,
      lastReadAt: chat.lastReadAt,
      projectId: chat.projectId,
      remoteAgentId: chat.remoteAgentId,
      builtinSpecialistKey: chat.builtinSpecialistKey,
      workMode: chat.workMode,
      spokenTurns: chat.spokenTurns,
      quickTurns: chat.quickTurns,
      customAgentId: customAgent.id,
      customAgentName: customAgent.name,
      customAgentAccent: customAgent.accent,
      customAgentMarkShape: customAgent.markShape,
      customAgentMarkTalk: customAgent.markTalk,
      customAgentMarkBrows: customAgent.markBrows,
      customAgentMarkGaze: customAgent.markGaze,
      customAgentInstructions: customAgent.instructions,
    })
    .from(chat)
    .leftJoin(customAgent, eq(customAgent.id, chat.customAgentId))
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
    .limit(1);

  if (!row) {
    return null;
  }

  const nextEventIndex = Number(row.nextIndex);
  const minEventIndex = Math.max(
    0,
    nextEventIndex - CHAT_HYDRATE_EVENT_LIMIT,
  );

  const events = await db
    .select({
      createdAt: chatEvent.createdAt,
      event: chatEvent.event,
      eventIndex: chatEvent.eventIndex,
    })
    .from(chatEvent)
    .where(
      and(
        eq(chatEvent.chatId, chatId),
        gte(chatEvent.eventIndex, minEventIndex),
        lt(chatEvent.eventIndex, nextEventIndex),
      ),
    )
    .orderBy(asc(chatEvent.eventIndex));
  const indexed: IndexedSessionEvent[] = events.map((eventRow) => ({
    eventIndex: eventRow.eventIndex,
    event: eventRow.event,
  }));
  const aligned = selectTurnAlignedWindow(indexed, {
    turnLimit: HYDRATE_TURN_LIMIT,
    hasRowsBefore: minEventIndex > 0,
  });
  const tailStart = aligned.rows[0]?.eventIndex ?? nextEventIndex;
  let started: IndexedSessionEvent | null = null;
  if (
    tailStart > 0 &&
    !aligned.rows.some((eventRow) => eventRow.event.type === "session.started")
  ) {
    const [startedRow] = await db
      .select({
        event: chatEvent.event,
        eventIndex: chatEvent.eventIndex,
      })
      .from(chatEvent)
      .where(
        and(
          eq(chatEvent.chatId, chatId),
          gte(chatEvent.eventIndex, 0),
          lt(chatEvent.eventIndex, tailStart),
          sql`${chatEvent.event}->>'type' = 'session.started'`,
        ),
      )
      .orderBy(desc(chatEvent.eventIndex))
      .limit(1);
    if (startedRow) {
      started = { eventIndex: startedRow.eventIndex, event: startedRow.event };
    }
  }
  const attached = attachSessionStarted(aligned.rows, started, aligned.hasOlder);
  const hydratedFromIndex = attached.rows.length === 0
    ? nextEventIndex
    : attached.hydratedFromIndex;

  const hydrated = projectChatWindow(attached.rows, row.eveSession);
  const eventValues = hydrated.events;
  const visibleIds = new Set(eventValues.flatMap((event) =>
    event.type === "delivery.consumed" ? event.data.history?.map((turn) => turn.id) ?? [] : [],
  ));
  const pendingMessageCreatedAt = row.pendingUserMessageCreatedAt;
  const readsFromArchive = useChatArchiveReads();
  const [saved, savedSettlement] = await Promise.all([
    readsFromArchive ? readChatArchive(userId, chatId) : null,
    readsFromArchive && pendingMessageCreatedAt && row.eveSession?.sessionId
      ? db.execute(sql`
        select 1 from chat_archive_fact t join chat c on c.id = t.chat_id
        where c.id = ${chatId} and c.user_id = ${userId}
          and t.session_id = c.eve_session->>'sessionId' and t.fact->>'kind' = 'turn'
          and t.occurred_at >= ${pendingMessageCreatedAt.toISOString()}::timestamptz
          and exists (select 1 from chat_archive_fact m where m.chat_id = t.chat_id
            and m.session_id = t.session_id and m.turn_id = t.turn_id and m.occurred_at <= t.occurred_at
            and m.occurred_at >= ${pendingMessageCreatedAt.toISOString()}::timestamptz
            and m.fact @> '{"kind":"message","role":"user"}'::jsonb)
        limit 1
      `)
      : null,
  ]);
  const replayIds = { ...hydrated.replayIds };
  const paintedIds = new Set<string>();
  const currentKeys = new Set(eventValues.flatMap(event => sourceKey(event) ?? []));
  const savedTimes = new Map<string, number>();
  const savedTurns = saved?.entries.flatMap(entry => {
    // Voice/quick remain in their compatible fields until clients can read
    // those sources from archive pages without displaying them twice.
    if (/^(spoken|quick):/.test(entry.id)) return [];
    const turns = archiveSpokenTurns([entry]);
    for (const turn of turns) savedTimes.set(turn.id, new Date(entry.occurredAt).getTime());
    if (entry.sessionId === row.eveSession?.sessionId && entry.line !== null && entry.slot !== null) {
      const type = entry.fact.kind === "message"
        ? entry.fact.role === "user" ? "delivery.consumed" : "content.completed" : undefined;
      const key = type && `${entry.line}:${entry.slot}:${type}`;
      if (key && turns.length) {
        const id = turns[0]!.id;
        replayIds[key] = id;
        if (currentKeys.has(key)) paintedIds.add(id);
      }
    }
    return turns;
  }) ?? [];
  function withSavedTurns(safe: readonly SpokenTurn[], fallback: readonly SpokenTurn[]) {
    if (!safe.length) return fallback;
    const times = new Map(savedTimes);
    for (const { event, eventIndex, createdAt } of events) {
      const time = new Date(event.meta?.at ?? createdAt).getTime();
      const ids = [`event:${eventIndex}`];
      if (event.type === "delivery.consumed") {
        for (const turn of event.data.history ?? []) if (turn.id) ids.push(turn.id);
      }
      for (const id of ids) if (!times.has(id)) times.set(id, time);
    }
    return mergeTranscript(
      fallback.map(turn => safe.find(saved => saved.id === turn.id) ?? turn),
      safe,
    ).sort((a, b) => (times.get(a.id) ?? 0) - (times.get(b.id) ?? 0));
  }
  const hasCurrentTurnCompleted = Boolean(savedSettlement?.rows.length ||
    pendingMessageCreatedAt &&
    events.some(
      (eventRow) =>
        eventRow.createdAt >= pendingMessageCreatedAt &&
        isChatTurnSettledEvent(eventRow.event),
    ),
  );

  const customAgentRef: CustomAgentRef | null =
    row.customAgentId && row.customAgentName && row.customAgentAccent
      ? {
          id: row.customAgentId,
          name: row.customAgentName,
          accent: row.customAgentAccent,
          markShape: isAgentMarkShape(row.customAgentMarkShape)
            ? row.customAgentMarkShape
            : "oval",
          markTalk: isAgentMarkTalk(row.customAgentMarkTalk)
            ? row.customAgentMarkTalk
            : "hinge",
          markBrows: isAgentMarkBrows(row.customAgentMarkBrows)
            ? row.customAgentMarkBrows
            : "none",
          markGaze: isAgentMarkGaze(row.customAgentMarkGaze)
            ? row.customAgentMarkGaze
            : "wander",
          instructions: row.customAgentInstructions ?? "",
        }
      : null;

  return {
    events: eventValues,
    eventIndices: hydrated.eventIndices,
    transcript: withSavedTurns(savedTurns, hydrated.transcript),
    archive: withSavedTurns(savedTurns.filter(turn => !paintedIds.has(turn.id)), hydrated.archive)
      .filter(turn => !visibleIds.has(turn.id)),
    replayIds,
    replayThrough: hydrated.replayThrough,
    id: row.id,
    kind: row.kind,
    eveOnly: row.eveOnly,
    pendingUserMessage: hasCurrentTurnCompleted ? null : row.pendingUserMessage,
    lastReadAt: row.lastReadAt ? row.lastReadAt.toISOString() : null,
    projectId: row.projectId ?? null,
    remoteAgentId: row.remoteAgentId ?? null,
    customAgent: customAgentRef,
    builtinSpecialistKey: row.builtinSpecialistKey ?? null,
    workMode: row.workMode,
    session: row.eveSession
      ? {
          ...row.eveSession,
          streamIndex: hydrated.streamIndex ?? row.eveSession.streamIndex,
        }
      : undefined,
    spokenTurns: row.spokenTurns.filter((turn) => !visibleIds.has(turn.id)),
    quickTurns: row.quickTurns.filter((turn) => !visibleIds.has(turn.id)),
    title: row.title,
    nextEventIndex,
    hydratedFromIndex,
    hasOlder: hydratedFromIndex > 0 && attached.hasOlder,
    ...(saved ? { archiveBefore: saved.nextBefore } : {}),
  };
}

/** Previous turn page for a thread. Not a live session prefix. */
export async function getChatHistoryPageForUser(
  chatId: string,
  userId: string,
  beforeIndex: number,
): Promise<{
  readonly events: readonly SessionStreamEvent[];
  readonly turns: readonly SpokenTurn[];
  readonly nextBeforeIndex: number | null;
  readonly hasOlder: boolean;
} | null> {
  const [owned] = await db
    .select({ id: chat.id })
    .from(chat)
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
    .limit(1);
  if (!owned || !Number.isSafeInteger(beforeIndex) || beforeIndex <= 0) return owned ? {
    events: [],
    turns: [],
    nextBeforeIndex: null,
    hasOlder: false,
  } : null;

  const fetched = await db
    .select({
      event: chatEvent.event,
      eventIndex: chatEvent.eventIndex,
    })
    .from(chatEvent)
    .where(
      and(
        eq(chatEvent.chatId, chatId),
        gte(chatEvent.eventIndex, 0),
        lt(chatEvent.eventIndex, beforeIndex),
      ),
    )
    .orderBy(desc(chatEvent.eventIndex))
    .limit(CHAT_HYDRATE_EVENT_LIMIT);
  const indexed: IndexedSessionEvent[] = fetched
    .map((eventRow) => ({
      eventIndex: eventRow.eventIndex,
      event: eventRow.event,
    }))
    .reverse();
  const aligned = selectTurnAlignedWindow(indexed, {
    turnLimit: HYDRATE_TURN_LIMIT,
    hasRowsBefore: fetched.length === CHAT_HYDRATE_EVENT_LIMIT,
  });
  const page = aligned.rows.filter((eventRow) => isHydratableSessionEvent(eventRow.event));
  const nextBeforeIndex = aligned.rows[0]?.eventIndex ?? null;
  let hasOlder = aligned.hasOlder;
  if (!hasOlder && nextBeforeIndex != null && nextBeforeIndex > 0) {
    const [earlier] = await db
      .select({ eventIndex: chatEvent.eventIndex })
      .from(chatEvent)
      .where(
        and(
          eq(chatEvent.chatId, chatId),
          gte(chatEvent.eventIndex, 0),
          lt(chatEvent.eventIndex, nextBeforeIndex),
        ),
      )
      .limit(1);
    hasOlder = Boolean(earlier);
  }
  return {
    events: page.map((eventRow) => eventRow.event),
    turns: displayArchive(aligned.rows),
    nextBeforeIndex,
    hasOlder: hasOlder && nextBeforeIndex != null && nextBeforeIndex > 0,
  };
}

/** Each call starts its own live:...:0 sequence. Keep previous calls and
 * distinguish a new recording from an idempotent resubmission. Return the
 * stored ids for the overlay, not the client drafts' reused ids. */
export async function persistSpokenTurnsForUser({
  chatId,
  userId,
  turns,
}: {
  readonly chatId: string;
  readonly userId: string;
  readonly turns: readonly SpokenTurn[];
}): Promise<SpokenTurn[] | null> {
  if (!turns.length) return null;
  const batch = JSON.stringify(turns);
  const suffix = createHash("sha256").update(batch).digest("hex").slice(0, 20);
  const recording = turns.map(turn => ({ ...turn, id: `${turn.id}:call:${suffix}` }));
  const [row] = await db
    .update(chat)
    .set({
      spokenTurns: sql`case
        when ${chat.spokenTurns} @> ${batch}::jsonb
          or ${chat.spokenTurns} @> ${JSON.stringify(recording)}::jsonb then ${chat.spokenTurns}
        when ${chat.spokenTurns} <> '[]'::jsonb or cardinality(${chat.historyImportedIds}) > 0
          or ${chat.historyClaim} is not null
          then ${chat.spokenTurns} || ${JSON.stringify(recording)}::jsonb
        else ${batch}::jsonb end`,
      title: sql<string>`
        case
          when ${chat.title} = ${DEFAULT_CHAT_TITLE}
          then ${createFallbackTitle(turns.find((turn) => turn.role === "user")?.text ?? "Live conversation")}
          else ${chat.title}
        end
      `,
      updatedAt: new Date(),
    })
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
    .returning({ spoken: chat.spokenTurns, importedIds: chat.historyImportedIds });

  if (!row) return null;
  const acked = new Set(row.importedIds);
  return row.spoken.filter(turn => !acked.has(turn.id));
}

export async function saveSpokenTurnsForUser(
  input: Parameters<typeof persistSpokenTurnsForUser>[0],
): Promise<boolean> {
  return (await persistSpokenTurnsForUser(input)) !== null;
}

/** @deprecated Read-only compatibility accessor. Only persisted deliveries acknowledge history. */
export async function takeSpokenTurnsForUser({
  chatId,
  userId,
}: {
  readonly chatId: string;
  readonly userId: string;
}): Promise<SpokenTurn[]> {
  const [row] = await db
    .select({ spokenTurns: chat.spokenTurns })
    .from(chat)
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
    .limit(1);

  return spokenTurnsFromRow(row);
}

/** Replace the chat's quick-path transcript (session-free answers). */
export async function saveQuickTurnsForUser({
  chatId,
  userId,
  turns,
}: {
  readonly chatId: string;
  readonly userId: string;
  readonly turns: readonly QuickTurn[];
}): Promise<boolean> {
  const [row] = await db
    .update(chat)
    .set({
      quickTurns: [...turns],
      title: sql<string>`
        case
          when ${chat.title} = ${DEFAULT_CHAT_TITLE}
          then ${createFallbackTitle(turns.find((turn) => turn.role === "user")?.text ?? "New chat")}
          else ${chat.title}
        end
      `,
      updatedAt: new Date(),
    })
    // Check again *at write time*: a prewarm or a different device may
    // have migrated the chat while the legacy reply was streaming.
    .where(and(
      eq(chat.id, chatId),
      eq(chat.userId, userId),
      eq(chat.eveOnly, false),
      eq(chat.kind, "chat"),
      isNull(chat.eveSession),
      isNull(chat.pendingUserMessage),
      isNull(chat.historyClaim),
      sql`not exists (select 1 from ${chatEvent} e where e.chat_id = ${chat}.id)`,
      sql`${JSON.stringify(turns)}::jsonb @> ${chat.quickTurns}`,
    ))
    .returning({ id: chat.id });

  return Boolean(row);
}

export async function markChatPendingMessage({
  chatId,
  message,
  userId,
}: {
  readonly chatId: string;
  readonly message: string;
  readonly userId: string;
}) {
  const pendingMessage = message.trim();

  if (!pendingMessage) {
    throw new Error("Message cannot be empty.");
  }

  const [row] = await db
    .update(chat)
    .set({
      pendingUserMessage: pendingMessage,
      pendingUserMessageCreatedAt: new Date(),
      automationHidden: false,
      title: sql<string>`
        case
          when ${chat.title} = ${DEFAULT_CHAT_TITLE}
          then ${createFallbackTitle(pendingMessage)}
          else ${chat.title}
        end
      `,
      updatedAt: new Date(),
    })
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
    .returning({
      id: chat.id,
      title: chat.title,
      updatedAt: chat.updatedAt,
    });

  if (!row) {
    throw new Error("Chat not found.");
  }

  return {
    id: row.id,
    title: row.title,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function clearChatPendingMessage({
  chatId,
  userId,
  expectedMessage,
}: {
  readonly chatId: string;
  readonly userId: string;
  readonly expectedMessage?: string;
}) {
  await db
    .update(chat)
    .set({
      pendingUserMessage: null,
      pendingUserMessageCreatedAt: null,
    })
    .where(and(
      eq(chat.id, chatId),
      eq(chat.userId, userId),
      expectedMessage === undefined ? undefined : eq(chat.pendingUserMessage, expectedMessage.trim()),
    ));
}

import { ChatWriteConflict, writeChat, type ChatWrite } from "@/lib/db/chat-write";

export async function skipChatAuthorization(input: ChatWrite & {
  readonly events: readonly SessionStreamEvent[];
}) {
  if (input.events.length === 0) {
    throw new Error("No authorization events to save.");
  }
  const row = await writeChat(input, "authorization", input.events);
  return {
    chat: {
      id: row.id,
      title: row.title,
      updatedAt: new Date(row.updatedAt).toISOString(),
    },
    eventCount: input.events.length,
    eventIndex: row.eventIndex,
  };
}

export async function saveChatSessionState(input: ChatWrite & {
  readonly session: ClientSessionState;
}) {
  await writeChat(input, "append", []);
}

export async function appendChatEvent(input: ChatWrite & {
  readonly event: SessionStreamEvent;
  readonly eventIndex: number;
}) {
  await appendChatEvents({ ...input, events: [input] });
}

export async function appendChatEvents(input: ChatWrite & {
  readonly events: readonly {
    readonly event: SessionStreamEvent;
    readonly eventIndex: number;
  }[];
}) {
  const { events } = input;
  const start = events?.[0]?.eventIndex;
  if (!Array.isArray(events) || (events.length && !Number.isSafeInteger(start))
    || events.some((item, offset) => item?.eventIndex !== start + offset)) {
    throw new ChatWriteConflict();
  }
  await writeChat(input, "append", events.map(entry => entry.event), start);
}

/** Event types that drive Recents presence (matches presenceByChatIds filter). */
export const CHAT_PRESENCE_EVENT_TYPES = [
  "interaction.opened",
  "interaction.settled",
  "turn.started",
  "turn.paused",
  "turn.settled",
  "delivery.consumed",
  "session.ended",
] as const;

export type ChatPresenceEventType = (typeof CHAT_PRESENCE_EVENT_TYPES)[number];

export function isChatPresenceEventType(
  type: string,
): type is ChatPresenceEventType {
  return (CHAT_PRESENCE_EVENT_TYPES as readonly string[]).includes(type);
}

/**
 * Upsert a presence-relevant stream event from an eve agent hook (no cookie).
 * Only negative keys belong to hooks. Recheck the binding while writing so
 * an old session cannot acknowledge a replacement session's history claim.
 * Returns null when no chat row is linked to the session yet.
 */
export async function appendChatEventForSession({
  sessionId,
  event,
  eventIndex,
  bumpUpdatedAt = true,
}: {
  readonly sessionId: string;
  readonly event: SessionStreamEvent;
  readonly eventIndex: number;
  readonly bumpUpdatedAt?: boolean;
}): Promise<{
  readonly chatId: string;
  readonly userId: string;
  readonly presence: ChatPresence;
  readonly hidden: boolean;
} | null> {
  if (!Number.isSafeInteger(eventIndex) || eventIndex >= 0) return null;
  const [row] = await db
    .select({
      id: chat.id,
      userId: chat.userId,
      lastReadAt: chat.lastReadAt,
      automationHidden: chat.automationHidden,
      quietCheckedAt: chat.quietCheckedAt,
    })
    .from(chat)
    .where(sql`${chat.eveSession} ->> 'sessionId' = ${sessionId}`)
    .limit(1);

  if (!row) {
    return null;
  }

  const [mirrored] = await db
    .insert(chatEvent)
    .select(db.select({
      id: sql<string>`gen_random_uuid()::text`.as("mirror_id"),
      chatId: chat.id,
      eventIndex: sql<number>`${eventIndex}::integer`.as("event_index"),
      event: sql<SessionStreamEvent>`${JSON.stringify(event)}::jsonb`.as("event"),
      createdAt: sql<Date>`now()`.as("created_at"),
    }).from(chat).where(and(
      eq(chat.id, row.id),
      sql`${chat.eveSession} ->> 'sessionId' = ${sessionId}`,
    )).for("no key update"))
    .onConflictDoUpdate({
      set: { event: sql`excluded.event` },
      target: [chatEvent.chatId, chatEvent.eventIndex],
    })
    .returning({ createdAt: chatEvent.createdAt });
  if (!mirrored) return null;

  // Only server-created, still-private runs can become quiet checks. Once
  // revealed, a later no_reply must never hide an existing conversation.
  const quiet = event.type === "turn.settled" && isSilentTurnSettlement(event.data);
  const reveal =
    row.automationHidden &&
    (event.type === "interaction.opened" ||
      (event.type === "turn.settled" && !quiet) ||
      (event.type === "turn.started" &&
        row.quietCheckedAt != null &&
        mirrored.createdAt > row.quietCheckedAt));
  const recordCheck = row.automationHidden && quiet && !row.quietCheckedAt;
  let hidden = row.automationHidden;
  if (bumpUpdatedAt || reveal || recordCheck) {
    const [updated] = await db
      .update(chat)
      .set({
        ...(bumpUpdatedAt ? { updatedAt: new Date() } : {}),
        ...(reveal ? { automationHidden: false } : {}),
        ...(recordCheck ? { quietCheckedAt: mirrored.createdAt } : {}),
      })
      .where(and(eq(chat.id, row.id), sql`${chat.eveSession} ->> 'sessionId' = ${sessionId}`))
      .returning({ hidden: chat.automationHidden });
    if (!updated) return null;
    hidden = updated.hidden;
  }
  if (hidden) {
    return { chatId: row.id, userId: row.userId, presence: "idle", hidden };
  }

  const presenceById = await presenceByChatIds([
    { id: row.id, lastReadAt: row.lastReadAt },
  ]);

  return {
    chatId: row.id,
    userId: row.userId,
    hidden,
    presence: presenceById.get(row.id) ?? "idle",
  };
}

export async function saveChatSnapshot(input: ChatWrite & {
  readonly events: readonly SessionStreamEvent[];
}) {
  await writeChat(input, "snapshot", input.events, 0);
}

export async function deleteChatForUser(
  chatId: string,
  userId: string,
  options?: {
    readonly requestHeaders?: Headers | HeadersInit;
  },
) {
  const [row] = await db
    .select({
      eveSession: chat.eveSession,
      customAgentId: chat.customAgentId,
      codeManifest: chat.codeManifest,
    })
    .from(chat)
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
    .limit(1);

  if (!row) {
    return;
  }

  const sessionId = row.eveSession?.sessionId;
  if (sessionId) {
    const { bestEffortEndEveSession } = await import("@/lib/eve/end-session");
    await bestEffortEndEveSession({
      sessionId,
      requestHeaders: options?.requestHeaders,
      reason: "chat_deleted",
    });
  }

  // Collect Blob pathnames before cascade deletes the rows.
  const fileBlobs = await db
    .select({ blobPathname: agentFile.blobPathname })
    .from(agentFile)
    .where(eq(agentFile.chatId, chatId));
  const pathnames = fileBlobs
    .map((file) => file.blobPathname)
    // Account artifacts survive deleting the chat that created them.
    // Deleting one must go through its Library tombstone.
    .filter((pathname): pathname is string => Boolean(pathname && !pathname.startsWith("artifacts/")));

  // Custom-agent threads own the agent: deleting the agent cascades the chat.
  if (row.customAgentId) {
    await db
      .delete(customAgent)
      .where(
        and(
          eq(customAgent.id, row.customAgentId),
          eq(customAgent.userId, userId),
        ),
      );
  } else {
    await db
      .delete(chat)
      .where(and(eq(chat.id, chatId), eq(chat.userId, userId)));
  }

  if (row.codeManifest) {
    const { closeProjectCodeWorkspace } = await import("@/lib/coder/project-code-lifecycle");
    await closeProjectCodeWorkspace({ userId, chatId }, row.codeManifest.projectId, true).catch(() => {
      console.error("[project-code] could not remove a deleted chat's sandbox");
    });
  }

  if (pathnames.length > 0) {
    const { deletePrivateBlobs } = await import("@/lib/blob/private");
    await deletePrivateBlobs(pathnames);
  }
}

/**
 * Search visible conversations by title, original transcripts or reply text.
 * Returns newest matches first (deduped), with an optional snippet.
 */
export async function searchChatsForUser(
  userId: string,
  query: string,
): Promise<readonly ChatSearchHit[]> {
  const trimmed = query.replace(/\s+/g, " ").trim();
  if (!trimmed) return [];

  const pattern = `%${escapeIlikePattern(trimmed)}%`;

  // One matching passage per chat. A long conversation with hundreds of
  // matches must not starve other chats or leak tool payloads into snippets.
  const passage = db.select({
    text: sql<string>`candidate.body`.as("body"),
  }).from(sql`(
    ${useChatArchiveReads() ? sql`
      select v.fact->>'text' as body from chat_archive_display v
      where v.chat_id = ${chat.id} and v.fact->>'kind' = 'message'
      union all
    ` : sql``}
    select line->>'text' as body
      from jsonb_array_elements(${chat.quickTurns} || ${chat.spokenTurns}) line
    union all
    select ${chat.pendingUserMessage}
    union all
    select part #>> '{}'
    from ${chatEvent} e
    cross join lateral jsonb_array_elements(case
      when e.event->>'type' = 'delivery.consumed' then
        jsonb_path_query_array(e.event, '$.data.history[*].text') ||
        jsonb_path_query_array(e.event, '$.data.parts[*] ? (@.type == "text").text')
      when e.event->>'type' = 'content.completed' and e.event #>> '{data,kind}' = 'text'
        and coalesce(e.event #>> '{data,phase}', 'reply') = 'reply'
        then jsonb_build_array(coalesce(e.event #>> '{data,value}', e.event #>> '{data,fallbackText}'))
      else '[]'::jsonb end) part
    where e.chat_id = ${chat.id} and e.event_index >= 0
  ) candidate`).where(sql`candidate.body ilike ${pattern} escape '\\'`).limit(1).as("passage");

  const page = await db
    .select({
      id: chat.id,
      title: chat.title,
      updatedAt: chat.updatedAt,
      projectId: chat.projectId,
      lastReadAt: chat.lastReadAt,
      kind: chat.kind,
      workMode: chat.workMode,
      eventText: sql<string | null>`passage.body`,
      titleMatched: sql<boolean>`${chat.title} ilike ${pattern} escape '\\'`,
    })
    .from(chat)
    .leftJoinLateral(passage, sql`true`)
    .where(
      and(
        eq(chat.userId, userId),
        eq(chat.automationHidden, false),
        or(
          sql`${chat.title} ilike ${pattern} escape '\\'`,
          sql`passage.body is not null`,
        ),
      ),
    )
    .orderBy(desc(chat.updatedAt), desc(chat.id))
    .limit(CHAT_SEARCH_LIMIT);
  const presenceByChatId = await presenceByChatIds(
    page.map((row) => ({ id: row.id, lastReadAt: row.lastReadAt })),
  );

  return page.map((row) => {
    const snippet =
      row.titleMatched || !row.eventText
        ? null
        : makeSearchSnippet(row.eventText, trimmed) || null;
    const presence = presenceByChatId.get(row.id) ?? "idle";
    return {
      id: row.id,
      title: row.title,
      updatedAt: row.updatedAt.toISOString(),
      lastReadAt: row.lastReadAt ? row.lastReadAt.toISOString() : null,
      projectId: row.projectId,
      workMode: row.workMode,
      waitingForInput: presence === "waiting",
      presence,
      mode: "quick",
      snippet,
    };
  });
}

export async function updateChatWorkModeForUser(
  chatId: string,
  userId: string,
  workMode: WorkMode,
) {
  const [row] = await db
    .update(chat)
    .set({ workMode, updatedAt: new Date() })
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
    .returning({ workMode: chat.workMode });
  return row ?? null;
}

/** Rename a chat the viewer owns. Empty titles are rejected. */
export async function updateChatTitleForUser(
  chatId: string,
  userId: string,
  title: string,
): Promise<{ readonly id: string; readonly title: string; readonly updatedAt: string } | null> {
  const nextTitle = title.replace(/\s+/g, " ").trim();
  if (!nextTitle) {
    throw new Error("Title cannot be empty.");
  }
  const capped =
    nextTitle.length > 72 ? `${nextTitle.slice(0, 69).trimEnd()}...` : nextTitle;

  const [row] = await db
    .update(chat)
    .set({ title: capped, updatedAt: new Date() })
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
    .returning({
      id: chat.id,
      title: chat.title,
      updatedAt: chat.updatedAt,
    });

  if (!row) return null;

  return {
    id: row.id,
    title: row.title,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Browser sandbox credentials for a chat. The control secret must never be
 * included in chat list or generic chat payloads — only browser routes and
 * the agent tool use this.
 */
export async function getChatBrowserSession(chatId: string): Promise<{
  readonly browserSandboxName: string | null;
  readonly browserControlSecret: string | null;
} | null> {
  const [row] = await db
    .select({
      browserSandboxName: chat.browserSandboxName,
      browserControlSecret: chat.browserControlSecret,
    })
    .from(chat)
    .where(eq(chat.id, chatId))
    .limit(1);

  return row ?? null;
}

export async function setChatBrowserSession({
  chatId,
  browserSandboxName,
  browserControlSecret,
}: {
  readonly chatId: string;
  readonly browserSandboxName: string;
  readonly browserControlSecret: string;
}): Promise<void> {
  await db
    .update(chat)
    .set({
      browserSandboxName,
      browserControlSecret,
      updatedAt: new Date(),
    })
    .where(eq(chat.id, chatId));
}

/**
 * screen-relay desktop credentials for a chat. The viewer URL includes a
 * token fragment and must never appear in chat list or model-visible payloads.
 */
export async function getChatDesktopSession(chatId: string): Promise<{
  readonly desktopSandboxName: string | null;
  readonly desktopViewerUrl: string | null;
} | null> {
  const [row] = await db
    .select({
      desktopSandboxName: chat.desktopSandboxName,
      desktopViewerUrl: chat.desktopViewerUrl,
    })
    .from(chat)
    .where(eq(chat.id, chatId))
    .limit(1);

  return row ?? null;
}

export async function setChatDesktopSession({
  chatId,
  desktopSandboxName,
  desktopViewerUrl,
}: {
  readonly chatId: string;
  readonly desktopSandboxName: string;
  readonly desktopViewerUrl: string | null;
}): Promise<void> {
  await db
    .update(chat)
    .set({
      desktopSandboxName,
      desktopViewerUrl,
      updatedAt: new Date(),
    })
    .where(eq(chat.id, chatId));
}

// ============================================================================
// Agent files
// ============================================================================

/**
 * Resolves the app chat id that owns an eve durable session. Returns null
 * when no chat row points at the session yet (for example while the very
 * first turn is still starting up).
 */
export async function getChatIdByEveSessionId(
  sessionId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ id: chat.id })
    .from(chat)
    .where(sql`${chat.eveSession} ->> 'sessionId' = ${sessionId}`)
    .limit(1);

  return row?.id ?? null;
}

/**
 * The chat row linked to an eve session, with its owner: persistAgentFile
 * derives the principal-scoped Blob key from the owner, never model input.
 */
export async function getChatLinkByEveSessionId(
  sessionId: string,
): Promise<{ id: string; userId: string; title: string } | null> {
  const [row] = await db
    .select({ id: chat.id, userId: chat.userId, title: chat.title })
    .from(chat)
    .where(sql`${chat.eveSession} ->> 'sessionId' = ${sessionId}`)
    .limit(1);

  return row ?? null;
}

export type UpsertAgentFileInput = {
  readonly chatId: string;
  readonly path: string;
  readonly content: string;
  /** Set when the current content lives in Blob; then `content` is history-only. */
  readonly blobPathname?: string;
  /**
   * Override stored size when `content` is not the real body (blob-primary
   * binaries use an empty history marker).
   */
  readonly byteLength?: number;
};

/**
 * Durable mirror of a sandbox write. Idempotent per chat + path so retried
 * tool steps cannot duplicate rows.
 */
export async function upsertAgentFile({
  chatId,
  path,
  content,
  blobPathname,
  byteLength: byteLengthOverride,
}: UpsertAgentFileInput): Promise<void> {
  const byteLength =
    typeof byteLengthOverride === "number" && byteLengthOverride >= 0
      ? byteLengthOverride
      : Buffer.byteLength(content, "utf8");

  // No transaction here: the neon-http driver (production) does not support
  // them ("No transactions support in neon-http driver"), so these run as
  // sequential statements. Order matters — update the current content first,
  // then append the revision: a failure in between leaves the file content
  // current with one missing history row (recoverable), instead of a history
  // entry for content the file never held. Concurrent saves are already
  // serialized per file by withFileLock in the tools.
  const [revisionRow] = await db
    .select({
      next: sql<number>`COALESCE(MAX(${agentFileRevision.revision}), 0) + 1`,
    })
    .from(agentFileRevision)
    .where(
      and(eq(agentFileRevision.chatId, chatId), eq(agentFileRevision.path, path)),
    );

  await db
    .insert(agentFile)
    .values({
      id: randomUUID(),
      chatId,
      path,
      // Blob-primary: when the content lives in Blob, the row holds the
      // reference and no duplicate content.
      content: blobPathname ? null : content,
      blobPathname: blobPathname ?? null,
      byteLength,
    })
    .onConflictDoUpdate({
      target: [agentFile.chatId, agentFile.path],
      set: {
        content: blobPathname ? null : content,
        blobPathname: blobPathname ?? null,
        byteLength,
        updatedAt: new Date(),
      },
    });

  await db.insert(agentFileRevision).values({
    id: randomUUID(),
    chatId,
    path,
    revision: revisionRow.next,
    content,
    byteLength,
  });
}

export type AgentFileMeta = {
  readonly id: string;
  readonly path: string;
  readonly byteLength: number;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export async function listAgentFiles(
  chatId: string,
): Promise<readonly AgentFileMeta[]> {
  const rows = await db
    .select({
      id: agentFile.id,
      path: agentFile.path,
      byteLength: agentFile.byteLength,
      createdAt: agentFile.createdAt,
      updatedAt: agentFile.updatedAt,
    })
    .from(agentFile)
    .where(eq(agentFile.chatId, chatId))
    .orderBy(desc(agentFile.updatedAt));

  const versions = await agentFileVersionCounts(chatId);

  return rows.map((row) => ({
    id: row.id,
    path: row.path,
    byteLength: row.byteLength,
    version: versions.get(row.path) ?? 1,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

// Current version number per path: MAX(revision) from the append-only
// history. Files without revisions (pre-history) read as version 1.
async function agentFileVersionCounts(
  chatId: string,
): Promise<ReadonlyMap<string, number>> {
  const rows = await db
    .select({
      path: agentFileRevision.path,
      version: sql<number>`MAX(${agentFileRevision.revision})`,
    })
    .from(agentFileRevision)
    .where(eq(agentFileRevision.chatId, chatId))
    .groupBy(agentFileRevision.path);

  return new Map(rows.map((row) => [row.path, Number(row.version) || 1]));
}

export type AgentFileContent = {
  readonly path: string;
  readonly content: string;
  readonly byteLength: number;
  readonly updatedAt: string;
};

export async function getAgentFile(
  chatId: string,
  fileId: string,
): Promise<AgentFileContent | null> {
  const [row] = await db
    .select({
      path: agentFile.path,
      content: agentFile.content,
      blobPathname: agentFile.blobPathname,
      userId: chat.userId,
      byteLength: agentFile.byteLength,
      updatedAt: agentFile.updatedAt,
    })
    .from(agentFile)
    .innerJoin(chat, eq(chat.id, agentFile.chatId))
    .where(and(eq(agentFile.chatId, chatId), eq(agentFile.id, fileId)))
    .limit(1);

  if (!row) {
    return null;
  }

  // Blob-primary: resolve the reference server-side. Binary paths return a
  // signed GET URL (clients download bytes); text paths return the body.
  // If the Blob read fails, fall back to any stored legacy content.
  if (row.blobPathname) {
    try {
      const object = row.blobPathname.startsWith("artifacts/")
        ? await (await import("@/lib/library/artifact-catalog")).artifactObjectPath(row.userId, row.blobPathname)
        : row.blobPathname;
      if (object && isBinaryWorkspacePath(row.path)) {
        const url = await signedPrivateBlobGetUrl(object);
        return {
          path: row.path,
          content: url,
          byteLength: row.byteLength,
          updatedAt: row.updatedAt.toISOString(),
        };
      }

      const content = object ? await readPrivateBlobText(object) : null;
      if (content !== null) {
        return {
          path: row.path,
          content,
          byteLength: row.byteLength,
          updatedAt: row.updatedAt.toISOString(),
        };
      }
    } catch {
      // Fall through to stored content below.
    }
  }

  if (row.content === null) {
    return null;
  }

  return {
    path: row.path,
    content: row.content,
    byteLength: row.byteLength,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Files to seed into a fresh sandbox for this session's chat. */
export async function listAgentFileSeeds(
  chatId: string,
): Promise<
    readonly { path: string; content: string; updatedAt: Date }[]
  > {
  const rows = await db
    .select({
      path: agentFile.path,
      content: agentFile.content,
      updatedAt: agentFile.updatedAt,
    })
    .from(agentFile)
    .where(and(eq(agentFile.chatId, chatId), isNull(agentFile.blobPathname)))
    .orderBy(asc(agentFile.createdAt));

  // Rows with a blob_pathname reference are restored from Blob by the
  // sandbox's artifact restore (principal-scoped, newer-wins); only legacy
  // rows whose content lives here still seed from Postgres.
  return rows.filter((row) => row.content !== null) as readonly {
    path: string;
    content: string;
    updatedAt: Date;
  }[];
}

// ============================================================================
// Agent attachments (uploaded PDFs/images; extracted text read via tool)
// ============================================================================

export type SaveAgentAttachmentInput = {
  readonly id?: string;
  readonly userId: string;
  readonly name: string;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly blobUrl: string | null;
  readonly blobDigest?: string;
  readonly blobPath?: string;
  readonly pdfType: string | null;
  readonly pageCount: number | null;
  readonly pages: ReadonlyArray<{ page: number; markdown: string }> | null;
  readonly extractionNote: string | null;
};

/** Registers an uploaded attachment and returns its stable id. */
export async function saveAgentAttachment({
  id = randomUUID(),
  userId,
  name,
  mediaType,
  byteLength,
  blobUrl,
  blobDigest,
  blobPath,
  pdfType,
  pageCount,
  pages,
  extractionNote,
}: SaveAgentAttachmentInput): Promise<string> {
  const dataKey = pages ? await getOrCreateUserDataKey(userId) : null;
  const storedPages = pages
    ? encryptUserJson(
        pages.map((page) => ({ ...page })),
        dataKey,
      )
    : null;

  if (blobPath && blobDigest) {
    const saved = await db.execute(sql`
      WITH allocation AS MATERIALIZED (
        SELECT object_path FROM desktop_artifact_object
        WHERE user_id = ${userId} AND object_path = ${blobPath} AND collect_after IS NOT NULL
          AND publish_until > clock_timestamp() FOR UPDATE
      ) INSERT INTO agent_attachment
        (id, user_id, name, media_type, byte_length, blob_url, pdf_type, page_count, pages,
         extraction_note, desktop_blob_digest, desktop_blob_state, desktop_blob_path)
      SELECT ${id}, ${userId}, ${name}, ${mediaType}, ${byteLength}, ${blobUrl},
        ${pdfType}, ${pageCount}, ${storedPages === null ? null : JSON.stringify(storedPages)}::jsonb,
        ${extractionNote}, ${blobDigest}, 'available', object_path FROM allocation RETURNING id`);
    if (!saved.rows.length) throw new Error("The attachment upload expired.");
    return id;
  }
  await db.insert(agentAttachment).values({
    id,
    userId,
    name,
    mediaType,
    byteLength,
    blobUrl,
    desktopBlobState: blobUrl ? null : "missingSource",
    pdfType,
    pageCount,
    pages: storedPages,
    extractionNote,
  });

  return id;
}

/**
 * Attachment ownership runs through the chat: the eve session maps to a chat
 * row whose user must match the attachment's uploader.
 */
export async function getAgentAttachmentPage(
  attachmentId: string,
  sessionId: string,
  page: number,
): Promise<{ name: string; pageCount: number; markdown: string } | null> {
  const [chatRow] = await db
    .select({ userId: chat.userId })
    .from(chat)
    .where(sql`${chat.eveSession} ->> 'sessionId' = ${sessionId}`)
    .limit(1);

  if (!chatRow) {
    return null;
  }

  const [[row], dataKey] = await Promise.all([
    db
      .select({
        name: agentAttachment.name,
        pageCount: agentAttachment.pageCount,
        pages: agentAttachment.pages,
      })
      .from(agentAttachment)
      .where(
        and(
          eq(agentAttachment.id, attachmentId),
          eq(agentAttachment.userId, chatRow.userId),
        ),
      )
      .limit(1),
    getUserDataKeyIfPresent(chatRow.userId),
  ]);

  if (!row) {
    return null;
  }

  const pages =
    decryptUserJson<Array<{ page: number; markdown: string }>>(
      row.pages,
      dataKey,
    ) ?? [];

  if (page > 0) {
    const found = pages.find((entry) => entry.page === page);
    return found
      ? { name: row.name, pageCount: row.pageCount ?? 0, markdown: found.markdown }
      : null;
  }

  return { name: row.name, pageCount: row.pageCount ?? 0, markdown: "" };
}

// Per-user usage rows for the settings page. Prefer current eve facts
// (`usage.recorded` + `model.started`); also read legacy `step.completed` /
// `step.started` so older chats still contribute. Events persist while the
// client streams the turn, so this reflects what the chat event log captured.
export type UserUsageRow = {
  readonly chatId: string;
  readonly turnId: string | null;
  readonly modelId: string | null;
  readonly createdAt: Date;
  readonly costUsd: number | null;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly cacheReadTokens: number | null;
  readonly cacheWriteTokens: number | null;
};

/** Inclusive start / exclusive end window over `chat_event.created_at`. */
export type UserUsageRowRange = {
  readonly from?: Date | null;
  readonly to?: Date | null;
};

export async function getUserUsageRows(
  userId: string,
  range?: UserUsageRowRange,
): Promise<UserUsageRow[]> {
  const nullableNumber = (value: unknown): number | null => {
    if (value === null || value === undefined) {
      return null;
    }

    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const createdAtWindow = [
    range?.from ? gte(chatEvent.createdAt, range.from) : undefined,
    range?.to ? lt(chatEvent.createdAt, range.to) : undefined,
  ].filter((clause): clause is NonNullable<typeof clause> => clause != null);

  const [usageRows, legacySteps, models, legacyModels] = await Promise.all([
    db
      .select({
        chatId: chatEvent.chatId,
        turnId: sql<string | null>`coalesce(
          ${chatEvent.event} -> 'scope' ->> 'turnId',
          ${chatEvent.event} -> 'data' ->> 'turnId'
        )`,
        runId: sql<string | null>`coalesce(
          ${chatEvent.event} -> 'data' -> 'owner' ->> 'runId',
          ${chatEvent.event} -> 'data' ->> 'runId',
          ${chatEvent.event} -> 'scope' ->> 'runId'
        )`,
        kind: sql<string | null>`${chatEvent.event} -> 'data' ->> 'kind'`,
        ownerCallId: sql<string | null>`${chatEvent.event} -> 'data' -> 'owner' ->> 'callId'`,
        createdAt: chatEvent.createdAt,
        costUsd: sql<unknown>`coalesce(
          ${chatEvent.event} -> 'data' -> 'usage' ->> 'costUsd',
          ${chatEvent.event} -> 'data' ->> 'costUsd'
        )`,
        inputTokens: sql<unknown>`coalesce(
          ${chatEvent.event} -> 'data' -> 'usage' ->> 'inputTokens',
          ${chatEvent.event} -> 'data' ->> 'inputTokens'
        )`,
        outputTokens: sql<unknown>`coalesce(
          ${chatEvent.event} -> 'data' -> 'usage' ->> 'outputTokens',
          ${chatEvent.event} -> 'data' ->> 'outputTokens'
        )`,
        cacheReadTokens: sql<unknown>`coalesce(
          ${chatEvent.event} -> 'data' -> 'usage' ->> 'cacheReadTokens',
          ${chatEvent.event} -> 'data' ->> 'cacheReadTokens'
        )`,
        cacheWriteTokens: sql<unknown>`coalesce(
          ${chatEvent.event} -> 'data' -> 'usage' ->> 'cacheWriteTokens',
          ${chatEvent.event} -> 'data' ->> 'cacheWriteTokens'
        )`,
      })
      .from(chatEvent)
      .innerJoin(chat, eq(chatEvent.chatId, chat.id))
      .where(
        and(
          eq(chat.userId, userId),
          sql`${chatEvent.event} ->> 'type' = 'usage.recorded'`,
          ...createdAtWindow,
        ),
      ),
    db
      .select({
        chatId: chatEvent.chatId,
        turnId: sql<string | null>`${chatEvent.event} -> 'data' ->> 'turnId'`,
        createdAt: chatEvent.createdAt,
        costUsd: sql<unknown>`${chatEvent.event} -> 'data' -> 'usage' ->> 'costUsd'`,
        inputTokens: sql<unknown>`${chatEvent.event} -> 'data' -> 'usage' ->> 'inputTokens'`,
        outputTokens: sql<unknown>`${chatEvent.event} -> 'data' -> 'usage' ->> 'outputTokens'`,
        cacheReadTokens: sql<unknown>`${chatEvent.event} -> 'data' -> 'usage' ->> 'cacheReadTokens'`,
        cacheWriteTokens: sql<unknown>`${chatEvent.event} -> 'data' -> 'usage' ->> 'cacheWriteTokens'`,
      })
      .from(chatEvent)
      .innerJoin(chat, eq(chatEvent.chatId, chat.id))
      .where(
        and(
          eq(chat.userId, userId),
          sql`${chatEvent.event} ->> 'type' = 'step.completed'`,
          ...createdAtWindow,
        ),
      ),
    db
      .select({
        chatId: chatEvent.chatId,
        runId: sql<string | null>`${chatEvent.event} -> 'data' ->> 'runId'`,
        turnId: sql<string | null>`coalesce(
          ${chatEvent.event} -> 'scope' ->> 'turnId',
          ${chatEvent.event} -> 'data' ->> 'turnId'
        )`,
        modelId: sql<string | null>`${chatEvent.event} -> 'data' ->> 'modelId'`,
      })
      .from(chatEvent)
      .innerJoin(chat, eq(chatEvent.chatId, chat.id))
      .where(
        and(
          eq(chat.userId, userId),
          sql`${chatEvent.event} ->> 'type' = 'model.started'`,
          ...createdAtWindow,
        ),
      ),
    db
      .select({
        chatId: chatEvent.chatId,
        turnId: sql<string | null>`${chatEvent.event} -> 'data' ->> 'turnId'`,
        modelId: sql<string | null>`${chatEvent.event} -> 'data' ->> 'modelId'`,
      })
      .from(chatEvent)
      .innerJoin(chat, eq(chatEvent.chatId, chat.id))
      .where(
        and(
          eq(chat.userId, userId),
          sql`${chatEvent.event} ->> 'type' = 'step.started'`,
          ...createdAtWindow,
        ),
      ),
  ]);

  const modelByRun = new Map<string, string | null>();
  const modelByTurn = new Map<string, string | null>();
  for (const row of models) {
    if (row.runId) {
      modelByRun.set(`${row.chatId}::${row.runId}`, row.modelId);
    }
    if (row.turnId) {
      modelByTurn.set(`${row.chatId}::${row.turnId}`, row.modelId);
    }
  }
  for (const row of legacyModels) {
    if (!row.turnId) continue;
    modelByTurn.set(`${row.chatId}::${row.turnId}`, row.modelId);
  }

  const fromUsage = usageRows
    .filter((row) => {
      if (row.kind === "delegated-late") return false;
      if (row.ownerCallId && !row.runId) return false;
      return true;
    })
    .map((row) => {
      const joinedModelId = row.runId
        ? (modelByRun.get(`${row.chatId}::${row.runId}`) ??
          (row.turnId
            ? (modelByTurn.get(`${row.chatId}::${row.turnId}`) ?? null)
            : null))
        : row.turnId
          ? (modelByTurn.get(`${row.chatId}::${row.turnId}`) ?? null)
          : null;
      const recorded = resolveRecordedModelCost({
        cacheReadTokens: nullableNumber(row.cacheReadTokens),
        cacheWriteTokens: nullableNumber(row.cacheWriteTokens),
        costUsd: nullableNumber(row.costUsd),
        inputTokens: nullableNumber(row.inputTokens),
        kind: row.kind,
        modelId: joinedModelId,
        outputTokens: nullableNumber(row.outputTokens),
      });
      return {
        cacheReadTokens: nullableNumber(row.cacheReadTokens),
        cacheWriteTokens: nullableNumber(row.cacheWriteTokens),
        chatId: row.chatId,
        costUsd: recorded.costUsd,
        createdAt: row.createdAt,
        inputTokens: nullableNumber(row.inputTokens),
        modelId: recorded.modelId,
        outputTokens: nullableNumber(row.outputTokens),
        turnId: row.turnId,
      };
    });

  // Prefer usage.recorded when present; only fall back to legacy steps when a
  // chat has no modern usage facts (avoid double-counting converted history).
  const chatsWithUsage = new Set(fromUsage.map((row) => row.chatId));
  const fromLegacy = legacySteps
    .filter((row) => !chatsWithUsage.has(row.chatId))
    .map((row) => {
      const joinedModelId = row.turnId
        ? (modelByTurn.get(`${row.chatId}::${row.turnId}`) ?? null)
        : null;
      const recorded = resolveRecordedModelCost({
        cacheReadTokens: nullableNumber(row.cacheReadTokens),
        cacheWriteTokens: nullableNumber(row.cacheWriteTokens),
        costUsd: nullableNumber(row.costUsd),
        inputTokens: nullableNumber(row.inputTokens),
        modelId: joinedModelId,
        outputTokens: nullableNumber(row.outputTokens),
      });
      return {
        cacheReadTokens: nullableNumber(row.cacheReadTokens),
        cacheWriteTokens: nullableNumber(row.cacheWriteTokens),
        chatId: row.chatId,
        costUsd: recorded.costUsd,
        createdAt: row.createdAt,
        inputTokens: nullableNumber(row.inputTokens),
        modelId: recorded.modelId,
        outputTokens: nullableNumber(row.outputTokens),
        turnId: row.turnId,
      };
    });

  return [...fromUsage, ...fromLegacy];
}
