// Client-side execution of live voice chat tools against eve + chats REST.

import type { SessionStore } from "eve/client";

import { isEveSessionInactive } from "../../lib/chat/eve-session-recovery";
import { protectPrewarm } from "./chat/intent-prewarm";
import { inactiveWriter } from "./chat/session-recovery";
import { isBillingDenial, paidActionMessage, type PaidActionGate } from "./chat/paid-action";
import {
  createChat,
  getChat,
  listChats,
  searchChats,
  type ChatListItem,
  type ChatSearchHit,
} from "./chats-client";
import {
  LIVE_ASK_PEARL_DEFAULT_TIMEOUT_MS,
  LIVE_ASK_PEARL_SEND_TIMEOUT_MS,
  LIVE_CHAT_TRANSCRIPT_MAX_CHARS,
  LIVE_VOICE_REPLY_MAX_CHARS,
  clampAskTimeout,
  formatChatTranscriptForVoice,
  formatTranscriptLines,
  lastAssistantPlainText,
  linesFromEveMessages,
  raceWithTimeout,
  truncateForVoice,
} from "./live-chat-tools";
import { hasPendingAction } from "./message-projection";
import { shouldRestoreUnsentDraft } from "./send-feedback";
import { buildTurnClientContext } from "./turn-client-context";

export type AskPearlContext = {
  readonly gate: PaidActionGate;
  readonly getStore: () => SessionStore;
  readonly getActiveChatId: () => string | null;
  readonly activeProjectId: string | null;
  readonly activeCustomAgentId?: string | null;
  readonly activeBuiltinSpecialistKey?: string | null;
  readonly selectChat: (chatId: string) => Promise<boolean>;
  readonly wasSendPrepared: (source: SessionStore) => boolean;
  readonly clearPendingMessage: (source: SessionStore, reason?: "denied") => void;
  readonly recoverDeadSession: (source: SessionStore) => boolean | Promise<boolean>;
  readonly clearSessionRecovery: (source: SessionStore) => void;
  /**
   * Fired when prepareSend first materializes a chat id on the voice anchor
   * (null → id). Does not retarget spoken save away from the anchor.
   */
  readonly onAnchorEnsured?: (chatId: string) => void;
};

export type AskPearlResult =
  | {
      readonly status: "ok";
      readonly chatId: string;
      readonly reply: string;
      readonly truncated: boolean;
    }
  | {
      readonly status: "needs_input";
      readonly chatId: string;
      readonly summary: string;
    }
  | {
      readonly status: "error";
      readonly error: string;
      readonly chatId?: string;
    };

export type LiveToolExecContext = AskPearlContext & {
  /** Voice-anchor chat id; ask_pearl defaults here (no new Recents rows). */
  readonly defaultChatId: string | null;
};

function compactChatListItem(chat: ChatListItem) {
  return {
    id: chat.id,
    title: chat.title,
    updatedAt: chat.updatedAt,
    presence: chat.presence ?? (chat.waitingForInput ? "waiting" : "idle"),
    projectId: chat.projectId ?? null,
  };
}

function compactSearchHit(chat: ChatSearchHit) {
  return {
    id: chat.id,
    title: chat.title,
    updatedAt: chat.updatedAt,
    presence: chat.presence,
    snippet: chat.snippet,
    projectId: chat.projectId,
  };
}

export async function runAskPearl(
  ctx: AskPearlContext,
  args: {
    readonly message: string;
    readonly chatId?: string | null;
    readonly timeoutMs?: number;
  },
): Promise<AskPearlResult> {
  const block = ctx.gate.getBlock();
  if (block) return { status: "error", error: paidActionMessage[block] };
  const message = args.message.trim();
  if (!message) {
    return { status: "error", error: "ask_pearl requires a non-empty message." };
  }

  const timeoutMs = clampAskTimeout(
    args.timeoutMs ?? LIVE_ASK_PEARL_DEFAULT_TIMEOUT_MS,
  );
  const sendTimeoutMs = Math.min(timeoutMs, LIVE_ASK_PEARL_SEND_TIMEOUT_MS);

  let store = ctx.getStore();
  const priorChatId = ctx.getActiveChatId();
  // Prefer explicit past-thread id, else voice anchor / active chat.
  // Do not createChat here — prepareSend on the anchor store creates if needed.
  let chatId = args.chatId?.trim() || priorChatId;

  if (chatId && chatId !== priorChatId) {
    const ok = await ctx.selectChat(chatId);
    if (!ok) {
      return { status: "error", error: `Could not open chat ${chatId}.`, chatId };
    }
    store = ctx.getStore();
  }

  const sendPayload = {
    message,
    clientContext: buildTurnClientContext(
      ctx.activeProjectId,
      chatId,
      ctx.activeCustomAgentId,
      ctx.activeBuiltinSpecialistKey,
    ),
  };

  const deadline = Date.now() + sendTimeoutMs;
  const send = async () => {
    if (Date.now() >= deadline) throw new Error("ask_pearl send timed out.");
    const denied = ctx.gate.getBlock();
    if (denied) throw new Error(paidActionMessage[denied]);
    if (ctx.getStore() !== store) throw new Error("The active chat changed before sending.");
    const delivery = await store.send(sendPayload);
    if (!delivery?.deliveryId && isBillingDenial(store.snapshot.error)) throw store.snapshot.error;
    return delivery;
  };

  const dispatch = async () => {
    const id = store.snapshot.session?.sessionId;
    if (id && inactiveWriter(store.snapshot)) {
      if (!await ctx.recoverDeadSession(store)) throw new Error("Could not resume the conversation.");
      return send();
    }
    try {
      return await send();
    } catch (error) {
      if (!id || Date.now() >= deadline || !isEveSessionInactive(error) || store.snapshot.session?.sessionId !== id ||
          ctx.gate.getBlock() || !await ctx.recoverDeadSession(store)) throw error;
      return send();
    }
  };

  try {
    const release = protectPrewarm(store);
    const delivery = await raceWithTimeout(
      dispatch().finally(release), sendTimeoutMs, "ask_pearl send",
    );
    if (!delivery?.deliveryId && shouldRestoreUnsentDraft(store.snapshot.error, ctx.wasSendPrepared(store))) {
      return {
        status: "error",
        error: "Could not start the eve turn.",
        chatId: ctx.getActiveChatId() ?? chatId ?? undefined,
      };
    }
    if (delivery?.deliveryId) {
      ctx.clearPendingMessage(store);
      ctx.clearSessionRecovery(store);
    }

    chatId = ctx.getActiveChatId() ?? chatId;
    if (chatId && !priorChatId) {
      ctx.onAnchorEnsured?.(chatId);
    }
    if (!chatId) {
      return { status: "error", error: "Could not resolve the voice chat id." };
    }

    const result = await delivery.result({
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (result.status === "cancelled") {
      void ctx.gate.refresh();
      return { status: "error", error: "The turn was cancelled.", chatId };
    }

    if (hasPendingAction(store.snapshot)) {
      const summary = truncateForVoice(
        result.reply?.trim() ||
          lastAssistantPlainText(store.snapshot.messages) ||
          "Pearl is waiting for a confirmation in the app.",
        LIVE_VOICE_REPLY_MAX_CHARS,
      ).text;
      return { status: "needs_input", chatId, summary };
    }

    if (result.status === "failed") {
      if (isBillingDenial(result.error)) void ctx.gate.refresh("denied");
      return {
        status: "error",
        error: result.error?.message ?? "The eve turn failed.",
        chatId,
      };
    }

    const raw =
      result.reply?.trim() ||
      lastAssistantPlainText(store.snapshot.messages) ||
      "";
    if (!raw) {
      return {
        status: "error",
        error: "The eve turn finished without a text reply.",
        chatId,
      };
    }
    const clipped = truncateForVoice(raw, LIVE_VOICE_REPLY_MAX_CHARS);
    return {
      status: "ok",
      chatId,
      reply: clipped.truncated
        ? `${clipped.text}\n\n(Reply truncated for speech.)`
        : clipped.text,
      truncated: clipped.truncated,
    };
  } catch (cause) {
    if (isBillingDenial(cause)) {
      ctx.clearPendingMessage(store, "denied");
      void ctx.gate.refresh("denied");
    }
    const error =
      cause instanceof Error ? cause.message : "Could not complete ask_pearl.";
    return {
      status: "error",
      error,
      chatId: ctx.getActiveChatId() ?? chatId ?? undefined,
    };
  }
}

export async function executeLiveChatTool(
  name: string,
  rawArgs: string,
  ctx: LiveToolExecContext,
): Promise<unknown> {
  let args: Record<string, unknown> = {};
  try {
    args = rawArgs.trim() ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    return { error: "Invalid tool arguments JSON." };
  }

  try {
    switch (name) {
      case "list_chats": {
        const cursor =
          typeof args.cursor === "string" && args.cursor.trim()
            ? args.cursor.trim()
            : null;
        const page = await listChats(cursor);
        return {
          chats: page.chats.map(compactChatListItem),
          nextCursor: page.nextCursor,
        };
      }
      case "search_chats": {
        const query = typeof args.query === "string" ? args.query.trim() : "";
        if (!query) return { error: "search_chats requires query." };
        const chats = await searchChats(query);
        return { chats: chats.map(compactSearchHit) };
      }
      case "read_chat": {
        const chatId = typeof args.chatId === "string" ? args.chatId.trim() : "";
        if (!chatId) return { error: "read_chat requires chatId." };
        const maxChars =
          typeof args.maxChars === "number" && Number.isFinite(args.maxChars)
            ? Math.max(500, Math.min(12_000, Math.floor(args.maxChars)))
            : LIVE_CHAT_TRANSCRIPT_MAX_CHARS;
        if (chatId === ctx.getActiveChatId()) {
          return {
            chatId,
            title: "Current chat",
            transcript: formatTranscriptLines(
              "Current chat",
              linesFromEveMessages(ctx.getStore().snapshot.messages),
              maxChars,
            ),
          };
        }
        const chat = await getChat(chatId);
        if (!chat) return { error: `Chat ${chatId} not found.` };
        return {
          chatId: chat.id,
          title: chat.title,
          transcript: formatChatTranscriptForVoice(chat, maxChars),
        };
      }
      case "create_chat": {
        // Rare during live; still creates a Recents row but does not move the
        // voice-anchor spoken-save target.
        const titleHint =
          typeof args.titleHint === "string" ? args.titleHint.trim() : "";
        const created = await createChat(
          titleHint || undefined,
          ctx.activeProjectId,
        );
        const ok = await ctx.selectChat(created.id);
        return {
          id: created.id,
          title: created.title,
          selected: ok,
        };
      }
      case "ask_pearl": {
        const message = typeof args.message === "string" ? args.message : "";
        const chatId =
          typeof args.chatId === "string" && args.chatId.trim()
            ? args.chatId.trim()
            : ctx.defaultChatId;
        return await runAskPearl(ctx, {
          message,
          chatId,
          timeoutMs:
            typeof args.timeoutMs === "number" ? args.timeoutMs : undefined,
        });
      }
      default:
        return { error: `Unknown tool: ${name}` };
    }
  } catch (cause) {
    return {
      error: cause instanceof Error ? cause.message : "Tool execution failed.",
    };
  }
}
