import {
  SessionStore,
  type ClientSessionState,
} from "eve/client";
import { AGENT_URL, getAuthCookie } from "../eve-transport";
import type { ActiveChat } from "../chats-client";
import { preferRenderableHydration } from "../../../lib/chat/hydration-prefix";
import { mobileSessionStoreOptions } from "./session-store-options";
import { createChatBinding } from "./binding";
import type { ChatBinding } from "./binding";

export function buildStore(input: {
  readonly chat: ActiveChat | null;
  readonly bindings: WeakMap<SessionStore, ChatBinding>;
  readonly touchRetained: (chatId: string, store: SessionStore) => void;
}): SessionStore {
  const { chat, bindings, touchRetained } = input;
  const repaired = preferRenderableHydration(
    chat?.events ?? [],
    (chat?.session as ClientSessionState | null | undefined) ?? null,
  );
  const initialSession = chat?.session
    ? {
        ...(chat.session as ClientSessionState),
        streamIndex:
          repaired.streamIndex ??
          (chat.session as ClientSessionState).streamIndex,
      }
    : undefined;
  const store = new SessionStore(
    mobileSessionStoreOptions({
      baseUrl: AGENT_URL,
      headers: () => {
        const credential = getAuthCookie();
        return credential
          ? { authorization: `Bearer ${credential}` }
          : ({} as Record<string, string>);
      },
      ...(repaired.events.length ? { initialEvents: repaired.events } : {}),
      ...(initialSession ? { initialSession } : {}),
    }),
  );
  const nextEventIndex = chat?.nextEventIndex ?? repaired.events.length;
  const hydratedFromIndex = chat?.hydratedFromIndex ?? 0;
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
      savedEventCount: repaired.events.length,
      archivedEvents: [...repaired.events],
    }),
  );
  if (chat) touchRetained(chat.id, store);
  return store;
}