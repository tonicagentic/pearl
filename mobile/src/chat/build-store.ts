import {
  SessionStore,
  type ClientSessionState,
} from "eve/client";
import { AGENT_URL, getAuthCookie } from "../eve-transport";
import type { ActiveChat } from "../chats-client";
import { projectChatWindow } from "../../../lib/chat/hydration-window";
import { mobileSessionStoreOptions } from "./session-store-options";
import { createChatBinding } from "./binding";
import type { ChatBinding } from "./binding";

export function buildStore(input: {
  readonly chat: ActiveChat | null;
  readonly bindings: WeakMap<SessionStore, ChatBinding>;
  readonly touchRetained: (chatId: string, store: SessionStore) => void;
}): SessionStore {
  const { chat, bindings, touchRetained } = input;
  const hydratedFromIndex = chat?.hydratedFromIndex ?? 0;
  const saved = chat?.session as ClientSessionState | undefined;
  // Older servers return only raw events. Apply the same isolation locally;
  // never re-fold a window that the server already validated.
  const seed = chat?.transcript ? chat : projectChatWindow(
    (chat?.events ?? []).map((event, i) => ({ event, eventIndex: hydratedFromIndex + i })),
    saved,
  );
  const initialSession = saved && {
    ...saved,
    streamIndex: "streamIndex" in seed ? seed.streamIndex : saved.streamIndex,
  };
  const store = new SessionStore(
    mobileSessionStoreOptions({
      baseUrl: AGENT_URL,
      headers: () => {
        const credential = getAuthCookie();
        return credential
          ? { authorization: `Bearer ${credential}` }
          : ({} as Record<string, string>);
      },
      ...(seed.events.length ? { initialEvents: seed.events } : {}),
      ...(initialSession ? { initialSession } : {}),
    }),
  );
  const nextEventIndex = chat?.nextEventIndex ?? chat?.events.length ?? 0;
  bindings.set(
    store,
    createChatBinding({
      id: chat?.id ?? null,
      title: chat?.title ?? "New chat",
      projectId: chat?.projectId ?? null,
      remoteAgentId: chat?.remoteAgentId ?? null,
      customAgent: chat?.customAgent ?? null,
      builtinSpecialistKey: chat?.builtinSpecialistKey ?? null,
      workMode: chat?.workMode,
      pendingMessage: chat?.pendingUserMessage ?? null,
      spokenTurns: chat?.spokenTurns,
      quickTurns: chat?.quickTurns,
      nextEventIndex,
      hydratedFromIndex,
      hasOlder: chat?.hasOlder ?? false,
      archiveBefore: chat?.archiveBefore,
      initialSession,
      seed,
      savedEventCount: seed.events.length,
      archivedEvents: [...seed.events],
    }),
  );
  if (chat) touchRetained(chat.id, store);
  return store;
}