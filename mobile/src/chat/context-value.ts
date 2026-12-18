import { createContext } from "react";
import type { SessionStore } from "eve/client";
import type { WorkMode } from "../../../lib/work-mode";
import type { LiveSpokenDraft, SpokenTurn } from "../../../lib/chat/spoken-turns";
import type {
  ChatListItem,
  ChatPresence,
  CustomAgentRef,
} from "../chats-client";

export type ChatListContextValue = {
  readonly chats: readonly ChatListItem[];
  readonly chatsLoading: boolean;
  /** True after the first history fetch settles, even if the list mounts later. */
  readonly chatsReady: boolean;
  readonly chatsError: string | null;
  readonly hasMoreChats: boolean;
  readonly loadMoreChats: () => Promise<void>;
  /**
   * Refresh the first page of Recents. Pass `{ silent: true }` for polls and
   * post-snapshot refreshes so the list does not flash loading and pages
   * already loaded via loadMore stay in memory.
   */
  readonly reloadChats: (options?: { readonly silent?: boolean }) => Promise<void>;
  /** Patch one Recents row from a silent presence push (or live store). */
  readonly patchChatPresence: (
    chatId: string,
    presence: ChatPresence,
    updatedAt?: string,
  ) => void;
  /** Delete a stored chat; opens a new chat when the deleted id is active. */
  readonly deleteChat: (chatId: string) => Promise<void>;
  /** Rename a stored chat and refresh local list / active title. */
  readonly renameChat: (chatId: string, title: string) => Promise<void>;
  /** Attach or detach a chat from a project; updates list + active binding. */
  readonly setChatProject: (
    chatId: string,
    projectId: string | null,
  ) => Promise<void>;
};

export type ChatOpenAnchor = {
  readonly chatId: string;
  readonly mode: "latest" | "first-unread";
  readonly lastReadAt: string | null;
};

export type ActiveChatContextValue = {
  /** The active eve store (one React-mounted store; others may be LRU-retained). */
  readonly store: SessionStore;
  /** Includes optimistic and temporary messages, but not an idle prewarm. */
  readonly hasActiveThread: boolean;
  readonly prewarmOnTyping: (source: SessionStore) => void;
  /**
   * Synchronous active store (ref). Use after `selectChat` / `createChat` when
   * React state may not have flushed yet — e.g. live voice tool handlers.
   */
  readonly getActiveStore: () => SessionStore;
  /** Synchronous active chat id (ref). */
  readonly getActiveChatId: () => string | null;
  /** Synchronous active custom-agent ref (after `selectChat`). */
  readonly getActiveCustomAgent: () => CustomAgentRef | null;
  readonly activeChatId: string | null;
  /** One-shot open-position hint for the current active chat thread. */
  readonly openAnchor: ChatOpenAnchor | null;
  /** Project linked to the active chat (Plan mode / project chats). */
  readonly activeProjectId: string | null;
  readonly setActiveProjectId: (projectId: string | null) => void;
  /** User-defined agent for the active durable thread, if any. */
  readonly activeCustomAgent: CustomAgentRef | null;
  readonly setActiveCustomAgent: (agent: CustomAgentRef | null) => void;
  /** Built-in specialist slug for the active session, if any. */
  readonly activeBuiltinSpecialistKey: string | null;
  readonly activeWorkMode: WorkMode;
  readonly workModeLocked: boolean;
  readonly setActiveWorkMode: (mode: WorkMode) => Promise<void>;
  /** Advances only when the user enters a fresh chat, never during a send. */
  readonly newChatEntry: number;
  readonly activeTitle: string;
  /**
   * Reattach an open or retained store (foreground, push, or reopen).
   * Hydrates from the network when the store was evicted.
   */
  readonly resumeChatFromPush: (chatId: string) => void;
  /** Reconnect the given (or active) store to its eve session. */
  readonly reconnect: (source?: SessionStore) => Promise<boolean>;
  /** Open a stored chat (replays its events, attaches its session). */
  readonly selectChat: (
    chatId: string,
    options?: {
      readonly switchToChatTab?: boolean;
      readonly openAnchor?: ChatOpenAnchor;
    },
  ) => Promise<boolean>;
  readonly selectionError: string | null;
  readonly persistenceError: string | null;
  /** Connection failure after reconnect backoff is exhausted. */
  readonly connectionError: string | null;
  readonly clearConnectionError: () => void;
  /**
   * Clear the one-shot dead-session guard after a replacement session
   * accepts a delivery, so a later expiry can recover again.
   */
  readonly clearSessionRecovery: (source: SessionStore) => void;
  readonly pendingMessage: string | null;
  readonly retrySync: () => Promise<void>;
  /** Whether the durable pending marker completed before this store's send. */
  readonly wasSendPrepared: (source: SessionStore) => boolean;
  /**
   * Drop the in-memory pending marker once send() returns a deliveryId (before
   * delivery.consumed). Matches the delivery.consumed clear so a follow-up
   * send is not blocked by a stale pendingMessage. A confirmed denial also
   * clears the matching durable marker because no delivery will consume it.
   */
  readonly clearPendingMessage: (source: SessionStore, reason?: "denied") => void;
  /**
   * Archive Pearl events and call `newSession()` once when the eve session is
   * inactive. Returns false if recovery was already attempted for this store.
   */
  readonly recoverDeadSession: (source: SessionStore) => Promise<boolean>;
  /** Bumps when a history page or a held transcript changes. */
  readonly transcriptRevision?: number;
  /** Read-only turns above the live tail. */
  readonly readOlderTranscript?: (source: SessionStore) => {
    readonly messages: readonly SpokenTurn[];
    readonly interrupted?: import("./session-recovery").InterruptedRequest;
    readonly replayIds: import("../../../lib/chat/transcript").TranscriptSeed["replayIds"];
    readonly hasOlder: boolean;
    readonly loading: boolean;
  };
  readonly loadOlderMessages?: (source: SessionStore) => Promise<void>;
  /** Drop the active chat and start fresh (the row is created on first send). */
  readonly newChat: () => void;
  /**
   * Start a fresh Pearl chat and prefill `text` as an editable draft.
   * The caller handles navigation and the user chooses when to send.
   */
  readonly startNewChatWithMessage: (text: string) => void;
  /** Read-only text archive. Never overlay it into a live eve writer. */
  readonly savedTranscript?: readonly SpokenTurn[] | null;
  /** Live voice lines shown until eve imports them on the next real send. */
  readonly spokenTurns: readonly SpokenTurn[];
  /** Persist a live call without starting a Pearl turn. */
  readonly saveSpokenTurns: (turns: readonly LiveSpokenDraft[]) => Promise<void>;
  /** Read-only legacy transcript. Hide individual rows only after import. */
  readonly quickTurns: readonly SpokenTurn[];
};

export type ActiveChatActionsValue = Pick<
  ActiveChatContextValue,
  | "getActiveStore"
  | "getActiveChatId"
  | "getActiveCustomAgent"
  | "setActiveProjectId"
  | "setActiveCustomAgent"
  | "resumeChatFromPush"
  | "reconnect"
  | "selectChat"
  | "clearConnectionError"
  | "clearSessionRecovery"
  | "retrySync"
  | "wasSendPrepared"
  | "clearPendingMessage"
  | "recoverDeadSession"
  | "newChat"
  | "startNewChatWithMessage"
  | "saveSpokenTurns"
>;

export type ChatsContextValue = ChatListContextValue & ActiveChatContextValue;

export const ChatListContext = createContext<ChatListContextValue | null>(null);
export const ActiveChatContext = createContext<ActiveChatContextValue | null>(
  null,
);
export const ActiveChatActionsContext =
  createContext<ActiveChatActionsValue | null>(null);