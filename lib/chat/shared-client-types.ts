/**
 * Shared chat DTO shapes for web + mobile clients.
 * Relative imports only so Expo/mobile tsconfig can resolve this file.
 */
import type { ClientSessionState, SessionStreamEvent } from "eve/client";

import type { QuickTurn } from "./quick-turns.ts";
import type { SpokenTurn } from "./spoken-turns.ts";
import type {
  AgentMarkBrows,
  AgentMarkGaze,
  AgentMarkShape,
  AgentMarkTalk,
} from "../custom-agents/mark.ts";

export type ChatPresence = "working" | "waiting" | "unread" | "idle";

// Legacy wire values still accepted by APIs; clients should treat all rows as chats.
export type ChatListMode = "quick" | "durable";

export type ChatListItem = {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: string;
  readonly lastReadAt?: string | null;
  readonly projectId?: string | null;
  readonly remoteAgentId?: string | null;
  readonly builtinSpecialistKey?: string | null;
  readonly waitingForInput: boolean;
  readonly presence: ChatPresence;
  readonly mode?: ChatListMode;
  readonly lastMessagePreview?: string | null;
  readonly isAutomation?: boolean;
};

export type ChatSearchHit = {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: string;
  readonly lastReadAt?: string | null;
  readonly projectId: string | null;
  readonly waitingForInput: boolean;
  readonly presence: ChatPresence;
  readonly mode?: ChatListMode;
  readonly snippet: string | null;
};

export type CustomAgentRef = {
  readonly id: string;
  readonly name: string;
  readonly accent: string;
  readonly markShape: AgentMarkShape;
  readonly markTalk: AgentMarkTalk;
  readonly markBrows: AgentMarkBrows;
  readonly markGaze: AgentMarkGaze;
  readonly instructions: string;
};

export type ActiveChat = import("./transcript").TranscriptSeed & {
  readonly events: readonly SessionStreamEvent[];
  readonly id: string;
  readonly lastReadAt?: string | null;
  readonly pendingUserMessage: string | null;
  readonly projectId: string | null;
  readonly remoteAgentId: string | null;
  readonly customAgent: CustomAgentRef | null;
  readonly builtinSpecialistKey: string | null;
  readonly session: ClientSessionState | undefined;
  readonly spokenTurns: readonly SpokenTurn[];
  readonly quickTurns: readonly QuickTurn[];
  readonly title: string;
  /**
   * Absolute durable index for the next append (max stored index + 1).
   * Prefer this over `events.length` — hydrate may return only a tail window.
   */
  readonly nextEventIndex: number;
  /**
   * Absolute index of the first hydrated event. Non-zero means this device
   * must not rewrite the full log (older rows were never loaded).
   */
  readonly hydratedFromIndex: number;
  /** Older turns exist above the hydrated tail. */
  readonly hasOlder?: boolean;
  /** Opaque archive sequence, independent of the legacy event index and eve cursor. */
  readonly archiveBefore?: number | null;
};

export type ChatArchiveEntry = import("./archive.ts").ArchiveEntry & {
  readonly sequence: number;
  readonly legacyIndex: number | null;
  readonly sessionId: string | null;
  readonly line: number | null;
  readonly slot: number | null;
};

export type ChatArchivePage = {
  readonly entries: readonly ChatArchiveEntry[];
  readonly nextBefore: number | null;
};
