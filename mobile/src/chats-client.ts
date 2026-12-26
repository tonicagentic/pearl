// Chat thread persistence for the mobile app: the same durable chats the web
// app shows, over the web app's REST surface, with the better-auth session
// credential from the eve transport.

import type { ClientSessionState, SessionStreamEvent } from 'eve/client';

import type { LiveSpokenDraft, SpokenTurn } from '../../lib/chat/spoken-turns';
import { archiveHistoryPath, readArchivePage } from "../../lib/chat/archive-scrollback";
import { displayTurns } from '../../lib/chat/offline-history';
import { reconcileBatch } from '../../lib/chat/transcript';
import type { WorkMode } from "../../lib/work-mode";
import type {
  ActiveChat as SharedActiveChat,
  ChatListItem as SharedChatListItem,
  ChatListMode,
  ChatSearchHit,
} from '../../lib/chat/shared-client-types';
import { AGENT_URL, getAuthCookie } from './eve-transport';
import { sessionInvalid } from './session-store';
import { reconcileHistory, searchHistory } from "./offline/history";
import { SendDenied } from "./chat/send-request";
import { authedFetch, authedJson } from "./http";

// Older responses and locally archived chats may predate work modes.
export type ActiveChat = SharedActiveChat & { readonly workMode?: WorkMode };
export type ChatListItem = SharedChatListItem & { readonly workMode?: WorkMode };
export type {
  ChatListMode,
  ChatPresence,
  ChatSearchHit,
  CustomAgentRef,
} from '../../lib/chat/shared-client-types';

export type AgentFileMeta = {
  readonly id: string;
  readonly path: string;
  readonly byteLength: number;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type ComputerPreview = {
  readonly kind: "dev-server" | "expo-simulator";
  readonly url: string;
  readonly label: string;
  readonly repoFullName: string | null;
};

/** Aggregate Computer-tab snapshot (no browser mint / secrets). */
export type ComputerState = {
  readonly session: ClientSessionState | null;
  readonly waitingForInput: boolean;
  readonly files: readonly AgentFileMeta[];
  readonly browser: { readonly active: boolean };
  readonly previews?: readonly ComputerPreview[];
};

function authHeaders(): Record<string, string> {
  const credential = getAuthCookie();

  return {
    'content-type': 'application/json',
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
  };
}

export async function listChats(
  cursor?: string | null,
  options?: {
    readonly builtinSpecialistKey?: string;
    readonly mode?: ChatListMode;
  },
): Promise<{ chats: ChatListItem[]; nextCursor: string | null }> {
  const params = new URLSearchParams();
  if (cursor) params.set("cursor", cursor);
  if (options?.builtinSpecialistKey) {
    params.set("builtinSpecialistKey", options.builtinSpecialistKey);
  }
  if (options?.mode) {
    params.set("mode", options.mode);
  }
  const query = params.toString() ? `?${params.toString()}` : "";
  const response = await fetch(`${AGENT_URL}/api/chats${query}`, {
    headers: authHeaders(),
    // Don't follow HTML login redirects from a misconfigured agent host.
    redirect: 'manual',
  });

  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
    throw new Error(`Failed to load chats (redirect ${response.status}).`);
  }

  if (!response.ok) {
    if (response.status === 401) {
      sessionInvalid();
    }
    throw new Error(`Failed to load chats (${response.status}).`);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new Error('Failed to load chats (unexpected response).');
  }

  const page = (await response.json()) as {
    chats: ChatListItem[];
    nextCursor: string | null;
  };
  return { ...page, chats: reconcileHistory(page.chats) };
}

/** Search all chats by title or message/event text. */
export async function searchChats(
  query: string,
  offline = false,
): Promise<readonly ChatSearchHit[]> {
  const q = query.trim();
  if (!q) return [];
  const local = searchHistory(q);
  if (offline) return local;
  const remote = await searchRemoteChats(q).catch((error) => {
    if (!local.length) throw error;
    return [];
  });
  const combined = new Map(local.map((hit) => [hit.id, hit]));
  for (const hit of reconcileHistory(remote)) {
    // A cached result can still have the old session-derived mode.
    const saved = combined.get(hit.id);
    combined.set(hit.id, saved ? { ...hit, snippet: saved.snippet ?? hit.snippet } : hit);
  }
  return [...combined.values()];
}

async function searchRemoteChats(q: string): Promise<readonly ChatSearchHit[]> {
  const response = await fetch(
    `${AGENT_URL}/api/chats/search?q=${encodeURIComponent(q)}`,
    {
      headers: authHeaders(),
      redirect: "manual",
    },
  );

  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    throw new Error(`Failed to search chats (redirect ${response.status}).`);
  }

  if (!response.ok) {
    if (response.status === 401) {
      sessionInvalid();
    }
    throw new Error(`Failed to search chats (${response.status}).`);
  }

  const data = (await response.json()) as { chats?: ChatSearchHit[] };
  return data.chats ?? [];
}

export async function getChat(id: string): Promise<ActiveChat | null> {
  const response = await fetch(
    `${AGENT_URL}/api/chats/${encodeURIComponent(id)}`,
    { headers: authHeaders() },
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    if (response.status === 401) {
      sessionInvalid();
    }
    throw new Error(`Failed to load the chat (${response.status}).`);
  }

  const data = (await response.json()) as { chat: ActiveChat | null };
  if (!data.chat) return null;
  const events = data.chat.events ?? [];
  return {
    ...data.chat,
    customAgent: data.chat.customAgent ?? null,
    builtinSpecialistKey: data.chat.builtinSpecialistKey ?? null,
    spokenTurns: displayTurns(data.chat.spokenTurns),
    quickTurns: displayTurns(data.chat.quickTurns),
    nextEventIndex: data.chat.nextEventIndex ?? events.length,
    hydratedFromIndex: data.chat.hydratedFromIndex ?? 0,
    hasOlder: data.chat.hasOlder ?? false,
  };
}

export type ChatHistoryPage = {
  readonly events: readonly SessionStreamEvent[];
  readonly turns?: readonly SpokenTurn[];
  readonly nextBeforeIndex: number | null;
  readonly hasOlder: boolean;
};

/** Read-only page above the live tail. Never a SessionStore prefix. */
export async function getChatHistory(
  id: string,
  beforeIndex: number,
): Promise<ChatHistoryPage | null> {
  const response = await fetch(
    `${AGENT_URL}/api/chats/${encodeURIComponent(id)}?beforeIndex=${beforeIndex}`,
    { headers: authHeaders() },
  );

  if (response.status === 404) return null;

  if (!response.ok) {
    if (response.status === 401) sessionInvalid();
    throw new Error(`Failed to load older messages (${response.status}).`);
  }

  const data = (await response.json()) as { history?: ChatHistoryPage | null };
  return data.history ?? null;
}

/** A missing archive is expected during rollout. Transient errors remain retryable. */
export async function getChatArchivePage(id: string, before: number) {
  const response = await authedFetch(archiveHistoryPath(id, before));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Failed to load older messages (${response.status}).`);
  return readArchivePage(await response.json());
}

/** Durable session cursor, files, and browser-active flag for the Computer tab. */
export async function fetchComputerState(
  chatId: string,
): Promise<ComputerState> {
  const response = await fetch(
    `${AGENT_URL}/api/chats/${encodeURIComponent(chatId)}/computer`,
    {
      headers: authHeaders(),
      redirect: "manual",
    },
  );

  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    throw new Error(`Failed to load computer state (redirect ${response.status}).`);
  }

  if (!response.ok) {
    if (response.status === 401) {
      sessionInvalid();
    }
    throw new Error(`Failed to load computer state (${response.status}).`);
  }

  return (await response.json()) as ComputerState;
}

/** Persist live voice turns without starting a Pearl turn. */
export async function saveSpokenTurns(
  chatId: string,
  turns: readonly LiveSpokenDraft[],
): Promise<readonly SpokenTurn[]> {
  const response = await fetch(
    `${AGENT_URL}/api/chats/${encodeURIComponent(chatId)}/spoken-turns`,
    {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify({ turns }),
    },
  );

  if (!response.ok) {
    if (response.status === 401) {
      sessionInvalid();
      throw new Error("Sign in to continue.");
    }
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Failed to save the live conversation (${response.status}).`);
  }

  const data = (await response.json()) as { spokenTurns?: SpokenTurn[] };
  return data.spokenTurns ?? [];
}

export async function createChat(
  pendingUserMessage?: string,
  projectId?: string | null,
  goalId?: string | null,
  options?: { readonly builtinSpecialistKey?: string | null; readonly workMode?: WorkMode },
): Promise<{
  id: string;
  title: string;
  updatedAt: string;
  projectId?: string | null;
  goalId?: string | null;
  builtinSpecialistKey?: string | null;
  workMode?: WorkMode;
}> {
  const response = await fetch(`${AGENT_URL}/api/chats`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      pendingUserMessage,
      projectId,
      goalId,
      builtinSpecialistKey: options?.builtinSpecialistKey ?? null,
      workMode: options?.workMode,
    }),
  });

  if (!response.ok) {
    if (response.status === 401) {
      sessionInvalid();
      throw new Error("Sign in to continue.");
    }
    throw new Error(`Failed to create the chat (${response.status}).`);
  }

  const data = (await response.json()) as {
    chat: {
      id: string;
      title: string;
      updatedAt: string;
      projectId?: string | null;
      goalId?: string | null;
    };
  };

  return data.chat;
}

export async function setChatWorkMode(chatId: string, workMode: WorkMode): Promise<void> {
  const saved = await authedJson<{ workMode: WorkMode }>(`/api/chats/${encodeURIComponent(chatId)}`, {
    method: "PATCH", json: { workMode },
  });
  if (saved.workMode !== workMode) throw new Error("Could not confirm work mode.");
}

/** Attach or detach an existing chat to/from a project. */
export async function setChatProject(
  chatId: string,
  projectId: string | null,
): Promise<void> {
  const response = await fetch(
    `${AGENT_URL}/api/chats/${encodeURIComponent(chatId)}`,
    {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ projectId }),
    },
  );

  if (!response.ok) {
    if (response.status === 401) {
      sessionInvalid();
    }
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(
      body.error ?? `Failed to update chat project (${response.status}).`,
    );
  }
}

/** Attach or detach an existing chat to/from a goal (and optionally a project). */
export async function setChatGoal(
  chatId: string,
  goalId: string | null,
  options?: { readonly projectId?: string | null },
): Promise<void> {
  const response = await fetch(
    `${AGENT_URL}/api/chats/${encodeURIComponent(chatId)}`,
    {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({
        goalId,
        ...(options?.projectId !== undefined
          ? { projectId: options.projectId }
          : {}),
      }),
    },
  );

  if (!response.ok) {
    if (response.status === 401) {
      sessionInvalid();
    }
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(
      body.error ?? `Failed to update chat goal (${response.status}).`,
    );
  }
}

export async function attachChatToGoal(
  chatId: string,
  goalId: string,
  projectId?: string | null,
): Promise<void> {
  await setChatGoal(chatId, goalId, {
    ...(projectId !== undefined ? { projectId } : {}),
  });
}

/** Rename a stored chat. */
export async function renameChat(
  chatId: string,
  title: string,
): Promise<{ readonly title: string; readonly updatedAt: string }> {
  const response = await fetch(
    `${AGENT_URL}/api/chats/${encodeURIComponent(chatId)}`,
    {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ title }),
    },
  );

  if (!response.ok) {
    if (response.status === 401) {
      sessionInvalid();
    }
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(body.error ?? `Failed to rename chat (${response.status}).`);
  }

  const data = (await response.json()) as {
    title?: string;
    updatedAt?: string;
  };

  return {
    title: data.title ?? title.trim(),
    updatedAt: data.updatedAt ?? new Date().toISOString(),
  };
}

export class ChatPersistError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ChatPersistError";
    this.status = status;
  }
}

export async function appendChatEvents(
  chatId: string,
  events: readonly { readonly event: SessionStreamEvent; readonly eventIndex: number }[],
  options?: {
    readonly session?: ClientSessionState;
    readonly expectedNextIndex?: number;
    readonly expectedSessionId?: string | null;
    readonly upgradeTitleFrom?: string;
  },
): Promise<{ readonly ok: true; readonly title?: string }> {
  if (events.length === 0 && !options?.session && !options?.upgradeTitleFrom) {
    return { ok: true };
  }
  const post = (append: typeof events, expectedNextIndex?: number, expectedSessionId?: string | null) =>
    fetch(`${AGENT_URL}/api/chats/${encodeURIComponent(chatId)}/sync`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ ...options, append, expectedNextIndex, expectedSessionId }),
    });
  let response = await post(events, options?.expectedNextIndex, options?.expectedSessionId);
  if (response.status === 409 && options?.session) {
    const suffix = reconcileBatch(await getChat(chatId), events, options.session);
    if (suffix) {
      if (!suffix.length) return { ok: true };
      response = await post(suffix, suffix[0]!.eventIndex, options.session.sessionId);
    }
  }
  if (!response.ok) {
    if (response.status === 401) sessionInvalid();
    throw new ChatPersistError(
      `Failed to save chat events (${response.status}).`,
      response.status,
    );
  }
  const data = (await response.json().catch(() => ({ ok: true }))) as {
    readonly ok?: boolean;
    readonly title?: unknown;
  };
  return {
    ok: true,
    ...(typeof data.title === "string" ? { title: data.title } : {}),
  };
}

/** Stamp the chat as read so home-list unread clears across devices. */
export async function markChatRead(chatId: string): Promise<void> {
  const response = await fetch(
    `${AGENT_URL}/api/chats/${encodeURIComponent(chatId)}/sync`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ markRead: true }),
    },
  );
  if (!response.ok) {
    if (response.status === 401) sessionInvalid();
    throw new Error(`Failed to mark chat read (${response.status}).`);
  }
}

export async function saveChatSnapshot(
  chatId: string,
  events: readonly SessionStreamEvent[],
  session: ClientSessionState | undefined,
): Promise<{ readonly ok: true; readonly title?: string }> {
  const response = await fetch(
    `${AGENT_URL}/api/chats/${encodeURIComponent(chatId)}/sync`,
    {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ events, session }),
    },
  );

  if (!response.ok) {
    if (response.status === 401) {
      sessionInvalid();
    }
    throw new ChatPersistError(
      `Failed to save the chat (${response.status}).`,
      response.status,
    );
  }

  const data = (await response.json().catch(() => ({ ok: true }))) as {
    readonly ok?: boolean;
    readonly title?: unknown;
  };
  return {
    ok: true,
    ...(typeof data.title === "string" ? { title: data.title } : {}),
  };
}

export async function saveChatSession(
  chatId: string,
  session: ClientSessionState,
  options?: { readonly upgradeTitleFrom?: string },
): Promise<{ readonly ok: true; readonly title?: string }> {
  const response = await fetch(
    `${AGENT_URL}/api/chats/${encodeURIComponent(chatId)}/sync`,
    {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        session,
        ...(options?.upgradeTitleFrom
          ? { upgradeTitleFrom: options.upgradeTitleFrom }
          : {}),
      }),
    },
  );

  if (!response.ok) {
    if (response.status === 401) {
      sessionInvalid();
    }
    throw new ChatPersistError(
      `Failed to save the chat session (${response.status}).`,
      response.status,
    );
  }

  const data = (await response.json().catch(() => ({ ok: true }))) as {
    readonly ok?: boolean;
    readonly title?: unknown;
  };
  return {
    ok: true,
    ...(typeof data.title === "string" ? { title: data.title } : {}),
  };
}

export async function deleteChat(chatId: string): Promise<void> {
  const response = await fetch(
    `${AGENT_URL}/api/chats/${encodeURIComponent(chatId)}`,
    {
      method: 'DELETE',
      headers: authHeaders(),
    },
  );

  if (!response.ok) {
    if (response.status === 401) {
      sessionInvalid();
    }
    throw new Error(`Failed to delete the chat (${response.status}).`);
  }
}

export type SendLimitResult =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly message: string;
      readonly retryAfter: number;
    };

type PrepareResult =
  | { readonly allowed: true; readonly chat: { id: string; title: string; projectId: string | null; workMode?: WorkMode } }
  | Extract<SendLimitResult, { allowed: false }>;

/** One authenticated operation for quota, chat binding and the pending marker. */
export async function prepareChatSend(input: {
  chatId: string | null;
  expectedSessionId?: string | null;
  requestId: string;
  kind?: "chat";
  message?: string;
  projectId: string | null;
  builtinSpecialistKey: string | null;
  workMode?: WorkMode;
  session?: ClientSessionState;
}): Promise<PrepareResult> {
  const response = await authedFetch("/api/chats/prepare", {
    method: "POST",
    redirect: "manual",
    json: input.chatId ? { ...input, workMode: undefined } : input,
  });
  if (!response.ok && response.status !== 429) {
    const message = response.status === 409
      ? "This conversation changed. Reopen it before sending."
      : `Could not prepare chat (${response.status}).`;
    if (response.status >= 400 && response.status < 500) {
      throw new SendDenied(message, response.status);
    }
    throw new Error(message);
  }
  const result = (await response.json()) as PrepareResult;
  if (result.allowed === false) return result;
  if (!response.ok || !result.allowed || !result.chat?.id ||
      (input.chatId && result.chat.id !== input.chatId)) {
    throw new Error("Could not confirm the chat for this send.");
  }
  return result;
}

/** Temporary chats have no row or persistent pending marker. */
export async function checkSendLimit(input?: {
  readonly message?: string;
}): Promise<SendLimitResult> {
  const response = await fetch(`${AGENT_URL}/api/chats/send-limit`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(
      input?.message !== undefined ? { message: input.message } : {},
    ),
  });
  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Sign in to send messages.");
  }
  if (!response.ok) {
    throw new Error(`Could not check send limit (${response.status}).`);
  }
  return (await response.json()) as SendLimitResult;
}
