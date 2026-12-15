import type { ActiveChat as SharedActiveChat, ChatListItem } from "@/lib/chat/shared-client-types";
import type { WorkMode } from "@/lib/work-mode";

export type ActiveChat = SharedActiveChat & {
  /** Older browser storage and cached route payloads predate work modes. */
  readonly workMode?: WorkMode;
};

export type {
  ChatListItem,
  ChatPresence,
  ChatSearchHit,
  CustomAgentRef,
} from "@/lib/chat/shared-client-types";

export type Viewer = {
  readonly email: string;
  readonly id: string;
  readonly image: string | null;
  readonly isAnonymous?: boolean;
  readonly name: string;
};

export type AuthMode = "email" | "local-dev" | "password" | "unconfigured" | "vercel";
export type StorageMode = "browser" | "database";

export type ChatListPage = {
  readonly items: readonly ChatListItem[];
  readonly nextCursor: string | null;
};

/** Durable custom agent row for the chat sidebar Agents section. */
export type SidebarAgentItem = {
  readonly id: string;
  readonly name: string;
  readonly chatId: string;
  readonly projectName: string | null;
};

export type SetupStatus = {
  readonly appReady: boolean;
  readonly authMode: AuthMode;
  readonly authReady: boolean;
  readonly connectionsAvailable: boolean;
  readonly databaseConfigured: boolean;
  readonly databaseReady: boolean;
  readonly databaseSchemaReady: boolean;
  readonly missing: readonly string[];
  readonly rateLimitReady: boolean;
  readonly storageMode: StorageMode;
};
