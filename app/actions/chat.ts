"use server";

import type { ClientSessionState, SessionStreamEvent } from "eve/client";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { drainPresence } from "@/lib/push/presence-outbox";
import {
  appendChatEvent,
  appendChatEvents,
  clearChatPendingMessage,
  createChat,
  deleteChatForUser,
  listChatsByUser,
  markChatPendingMessage,
  markChatRead,
  saveChatSnapshot,
  saveChatSessionState,
  skipChatAuthorization,
} from "@/lib/db/queries";
import {
  firstUserTextFromEvents,
  maybeUpgradeChatTitle,
} from "@/lib/chat/generate-title";
import { assertChatMessageLength } from "@/lib/chat/limits";
import { isBuiltinSpecialistSlug } from "@/lib/builtin-specialists/catalog";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const SEND_LIMIT = 25;
const SEND_WINDOW_SECONDS = 60 * 60;

function flushPresenceAfterResponse(chatId: string) {
  after(async () => {
    try {
      await drainPresence(chatId);
    } catch {
      // The lease expires and the cron retries without replaying the send.
      console.warn("[presence] deferred to scheduled delivery");
    }
  });
}

export async function createChatAction(input?: {
  readonly pendingUserMessage?: string;
  readonly projectId?: string | null;
  readonly builtinSpecialistKey?: string | null;
}) {
  const viewer = await requireViewer();

  if (input?.pendingUserMessage) {
    assertChatMessageLength(input.pendingUserMessage);
  }

  const specialistKey = input?.builtinSpecialistKey?.trim() || null;
  if (specialistKey && !isBuiltinSpecialistSlug(specialistKey)) {
    throw new Error("Unknown builtin specialist.");
  }

  await enforceRateLimit({
    key: viewer.id,
    limit: SEND_LIMIT,
    prefix: "chat:create",
    windowSeconds: SEND_WINDOW_SECONDS,
  });

  return createChat(viewer.id, {
    pendingUserMessage: input?.pendingUserMessage,
    projectId: input?.projectId,
    builtinSpecialistKey: specialistKey,
  });
}

/** Start a built-in specialist session and open it. */
export async function startBuiltinSpecialistChatAction(slug: string) {
  const created = await createChatAction({ builtinSpecialistKey: slug });
  redirect(`/chat/${created.id}`);
}

export async function checkSendLimitAction(input?: { readonly message?: string }) {
  const viewer = await requireViewer();

  try {
    if (input?.message) {
      assertChatMessageLength(input.message);
    }

    await enforceRateLimit({
      key: viewer.id,
      limit: SEND_LIMIT,
      prefix: "chat:send",
      windowSeconds: SEND_WINDOW_SECONDS,
    });

    return { allowed: true as const };
  } catch (error) {
    if (error instanceof RateLimitError) {
      return {
        allowed: false as const,
        message: error.message,
        retryAfter: error.retryAfter,
      };
    }

    throw error;
  }
}

export async function saveChatSnapshotAction(input: {
  readonly chatId: string;
  readonly events: readonly SessionStreamEvent[];
  readonly session: ClientSessionState | undefined;
}): Promise<{ readonly ok: true; readonly title?: string }> {
  const viewer = await requireViewer();

  await saveChatSnapshot({
    chatId: input.chatId,
    events: input.events,
    session: input.session,
    userId: viewer.id,
  });
  flushPresenceAfterResponse(input.chatId);

  const firstUserText = firstUserTextFromEvents(input.events);
  if (!firstUserText) {
    return { ok: true };
  }

  return upgradeChatTitleAction({
    chatId: input.chatId,
    firstUserText,
  });
}

/** Upgrade an auto title after an append-only turn finish (no full snapshot). */
export async function upgradeChatTitleAction(input: {
  readonly chatId: string;
  readonly firstUserText: string;
}): Promise<{ readonly ok: true; readonly title?: string }> {
  const viewer = await requireViewer();
  const title = await maybeUpgradeChatTitle({
    chatId: input.chatId,
    userId: viewer.id,
    firstUserText: input.firstUserText,
  });
  return title ? { ok: true, title } : { ok: true };
}

export async function markChatPendingMessageAction(input: {
  readonly chatId: string;
  readonly message: string;
}) {
  const viewer = await requireViewer();

  assertChatMessageLength(input.message);

  return markChatPendingMessage({
    chatId: input.chatId,
    message: input.message,
    userId: viewer.id,
  });
}

export async function clearChatPendingMessageAction(chatId: string, expectedMessage?: string) {
  const viewer = await requireViewer();
  if (expectedMessage !== undefined) assertChatMessageLength(expectedMessage);

  await clearChatPendingMessage({
    chatId,
    expectedMessage,
    userId: viewer.id,
  });

  return { ok: true };
}

export async function markChatReadAction(chatId: string) {
  const viewer = await requireViewer();
  const result = await markChatRead({ chatId, userId: viewer.id });
  if (!result) {
    throw new Error("Chat not found.");
  }
  return result;
}

export async function skipChatAuthorizationAction(input: {
  readonly chatId: string;
  readonly events: readonly SessionStreamEvent[];
  readonly session: ClientSessionState | undefined;
}) {
  const viewer = await requireViewer();

  return skipChatAuthorization({
    chatId: input.chatId,
    events: input.events,
    session: input.session,
    userId: viewer.id,
  });
}

export async function appendChatEventAction(input: {
  readonly chatId: string;
  readonly event: SessionStreamEvent;
  readonly eventIndex: number;
}) {
  const viewer = await requireViewer();

  await appendChatEvent({
    chatId: input.chatId,
    event: input.event,
    eventIndex: input.eventIndex,
    userId: viewer.id,
  });

  return { ok: true };
}

export async function appendChatEventsAction(input: {
  readonly chatId: string;
  readonly events: readonly {
    readonly event: SessionStreamEvent;
    readonly eventIndex: number;
  }[];
}) {
  const viewer = await requireViewer();

  await appendChatEvents({
    chatId: input.chatId,
    events: input.events,
    userId: viewer.id,
  });
  if (input.events.some(({ event }) => event.type === "turn.settled" || event.type === "turn.paused")) {
    flushPresenceAfterResponse(input.chatId);
  }

  return { ok: true };
}

export async function saveChatSessionStateAction(input: {
  readonly chatId: string;
  readonly session: ClientSessionState;
}) {
  const viewer = await requireViewer();

  await saveChatSessionState({
    chatId: input.chatId,
    session: input.session,
    userId: viewer.id,
  });

  return { ok: true };
}

export async function deleteChatAction(chatId: string) {
  const viewer = await requireViewer();
  const { headers } = await import("next/headers");
  const requestHeaders = await headers();

  await deleteChatForUser(chatId, viewer.id, { requestHeaders });

  return listChatsByUser(viewer.id);
}

async function requireViewer() {
  const setupStatus = await getSetupStatus();

  if (setupStatus.storageMode !== "database") {
    throw new Error("Database persistence is not enabled.");
  }

  const viewer = await getServerViewer(setupStatus);

  if (!viewer) {
    throw new Error("Sign in to continue.");
  }

  return viewer;
}
