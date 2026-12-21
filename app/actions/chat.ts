"use server";

import type { ClientSessionState, SessionStreamEvent } from "eve/client";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { drainPresence } from "@/lib/push/presence-outbox";
import { ChatWriteConflict, type ChatWriteGuard } from "@/lib/db/chat-write";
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
import { getChatRateLimitConfig } from "@/lib/chat/rate-limit-config";
import { isBuiltinSpecialistSlug } from "@/lib/builtin-specialists/catalog";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";
import { exportDiagnosticsForSettledTurns } from "@/lib/diagnostics/trace-export";
import { captureProductEvent } from "@/lib/observability/product-events";
import { flushPearlTracing, withPearlSpan } from "@/lib/observability/otel";
import { reportAppError } from "@/lib/observability/report-error";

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
  readonly businessEntityId?: string | null;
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
  const limits = getChatRateLimitConfig();

  await enforceRateLimit({
    key: viewer.id,
    limit: limits.create.limit,
    prefix: "chat:create",
    windowSeconds: limits.create.windowSeconds,
  });

  const created = await createChat(viewer.id, {
    pendingUserMessage: input?.pendingUserMessage,
    projectId: input?.projectId,
    businessEntityId: input?.businessEntityId,
    builtinSpecialistKey: specialistKey,
  });
  captureProductEvent({
    event: "chat_created",
    distinctId: viewer.id,
  });
  return created;
}

/** Start a built-in specialist session and open it. */
export async function startBuiltinSpecialistChatAction(slug: string) {
  const created = await createChatAction({ builtinSpecialistKey: slug });
  redirect(`/chat/${created.id}`);
}

export async function checkSendLimitAction(input?: { readonly message?: string }) {
  const viewer = await requireViewer();
  const limits = getChatRateLimitConfig();

  try {
    if (input?.message) {
      assertChatMessageLength(input.message);
    }

    await enforceRateLimit({
      key: viewer.id,
      limit: limits.send.limit,
      prefix: "chat:send",
      windowSeconds: limits.send.windowSeconds,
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

export async function saveChatSnapshotAction(input: ChatWriteGuard & {
  readonly chatId: string;
  readonly events: readonly SessionStreamEvent[];
  readonly session: ClientSessionState | undefined;
}): Promise<{ readonly ok: true; readonly title?: string }> {
  const viewer = await requireViewer();

  await saveChatSnapshot({
    ...input,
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

export async function skipChatAuthorizationAction(input: ChatWriteGuard & {
  readonly chatId: string;
  readonly events: readonly SessionStreamEvent[];
  readonly session: ClientSessionState | undefined;
}) {
  const viewer = await requireViewer();

  return skipChatAuthorization({
    ...input,
    userId: viewer.id,
  });
}

type WriteResult = { readonly ok: true } | { readonly ok: false; readonly conflict: true };

async function tryWrite(write: () => Promise<void>): Promise<WriteResult> {
  try {
    await write();
    return { ok: true };
  } catch (error) {
    if (error instanceof ChatWriteConflict) return { ok: false, conflict: true };
    throw error;
  }
}

export async function appendChatEventAction(input: ChatWriteGuard & {
  readonly chatId: string;
  readonly session?: ClientSessionState;
  readonly event: SessionStreamEvent;
  readonly eventIndex: number;
}) {
  const viewer = await requireViewer();
  return tryWrite(() => appendChatEvent({ ...input, userId: viewer.id }));
}

export async function appendChatEventsAction(input: ChatWriteGuard & {
  readonly chatId: string;
  readonly session?: ClientSessionState;
  readonly events: readonly {
    readonly event: SessionStreamEvent;
    readonly eventIndex: number;
  }[];
}): Promise<WriteResult> {
  const viewer = await requireViewer();

  const result = await tryWrite(() => appendChatEvents({ ...input, userId: viewer.id }));
  if (!result.ok) return result;
  if (input.events.some(({ event }) => event.type === "turn.settled" || event.type === "turn.paused")) {
    flushPresenceAfterResponse(input.chatId);
  }
  if (input.events.some(({ event }) => event.type === "turn.settled")) {
    const failed = input.events.some(({ event }) => {
      if (event.type !== "turn.settled") return false;
      const data = event.data as { outcome?: string; error?: unknown } | undefined;
      return data?.outcome === "failed" || Boolean(data?.error);
    });
    captureProductEvent({
      event: failed ? "chat_turn_failed" : "chat_turn_settled",
      distinctId: viewer.id,
    });
    after(async () => {
      try {
        await withPearlSpan("chat.turn", { "chat.failed": failed }, async () => {
          await exportDiagnosticsForSettledTurns({
            userId: viewer.id,
            chatId: input.chatId,
            events: input.events,
          });
        });
      } catch (error) {
        reportAppError(error, { source: "chat/diagnostics-export" });
      }
      await flushPearlTracing();
    });
  }

  return result;
}

export async function saveChatSessionStateAction(input: ChatWriteGuard & {
  readonly chatId: string;
  readonly session: ClientSessionState;
}) {
  const viewer = await requireViewer();

  return tryWrite(() => saveChatSessionState({ ...input, userId: viewer.id }));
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
