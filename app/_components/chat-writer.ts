import type { ClientSessionState, SessionStoreSnapshot } from "eve/client";
import { activeTurn, idle } from "eve/events";
import type { ActiveChat } from "@/lib/chat/types";

/** Keep open approvals live, but don't watch unused or settled sessions. */
export function followWebTurn(view: SessionStoreSnapshot["view"]) {
  return !idle(view) || activeTurn(view) !== undefined;
}

/** A possible interrupted first send is editable, never an instruction to
 * resubmit. Once a session exists, resume its authoritative stream instead. */
export function recoverFirstDraft(chat: ActiveChat | null) {
  if (chat?.session || chat?.nextEventIndex || chat?.events.length) return null;
  return chat?.pendingUserMessage?.trim() || null;
}

export function canWarmWriter(input: {
  active: boolean;
  authenticated: boolean;
  online: boolean;
  eligible: boolean;
  chat: ActiveChat | null;
}) {
  const { chat } = input;
  return (
    input.active && input.authenticated && input.online && input.eligible &&
    !chat?.session && !chat?.pendingUserMessage && !chat?.nextEventIndex &&
    !chat?.events.length && !chat?.quickTurns?.length && !chat?.spokenTurns?.length
  );
}

/** Scoped to one mounted eve writer. An uncertain prepare may already have
 * bound the session server-side; never end that session on navigation. */
export function createChatWriter(
  initial: ClientSessionState | undefined,
  retire: (session: ClientSessionState) => void,
) {
  let session = initial;
  let state: "empty" | "warming" | "preparing" | "bound" = initial ? "bound" : "empty";
  let abandoned = false;
  let retired = false;

  function retireIfUnused() {
    if (abandoned && state === "warming" && session && !retired) {
      retired = true;
      retire(session);
    }
  }

  return {
    get session() { return session; },
    get warming() { return state === "warming"; },
    get bound() { return state === "bound"; },
    get abandoned() { return abandoned; },
    warm() {
      if (state !== "empty" || abandoned) return false;
      state = "warming";
      return true;
    },
    observe(cursor: ClientSessionState | undefined) {
      session = cursor;
      retireIfUnused();
    },
    prepare() {
      // A late cursor wasn't included in the POST. It is still safe to
      // retire if the writer unmounts before that POST returns.
      if (state === "warming" && session) state = "preparing";
      return session;
    },
    denied() {
      if (state === "preparing") state = "warming";
      retireIfUnused();
    },
    bind() { state = "bound"; },
    abandon() {
      abandoned = true;
      retireIfUnused();
    },
  };
}
