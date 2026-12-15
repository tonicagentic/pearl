import type { SendTurnPayload } from "eve/client";
import {
  BUILTIN_SPECIALIST_MARKER,
  CHAT_ID_MARKER,
  CUSTOM_AGENT_ID_MARKER,
  PROJECT_ID_MARKER,
  REMOTE_AGENT_ID_MARKER,
  WORK_MODE_MARKER,
} from "../../../lib/agent-mode-context";
import type { WorkMode } from "../../../lib/work-mode";
import { expandHeldPastes } from "../../../lib/chat/large-paste";

export type PrepareSendDeps = {
  readonly projectId: string | null;
  readonly chatId: string | null;
  readonly context: Record<string, string>;
  readonly workMode?: WorkMode;
};

/** Preserve picker, agent and temporary-mode decisions from submission time.
 * The server supplies the current work mode along with the chat binding. */
export function enrichPrepareSendPayload(
  input: SendTurnPayload,
  deps: PrepareSendDeps,
): SendTurnPayload {
  const clientContext: Record<string, string> = {
    ...((input.clientContext as Record<string, string> | undefined) ?? {}),
    ...deps.context,
    ...(deps.chatId ? { [CHAT_ID_MARKER]: deps.chatId } : {}),
    ...(deps.projectId ? { [PROJECT_ID_MARKER]: deps.projectId } : {}),
  };
  // Retries can carry a stale preference. The specialist origin is for filing
  // only; it must not re-enable a specialist after an explicit switch to Auto.
  delete clientContext[BUILTIN_SPECIALIST_MARKER];
  if (deps.workMode && !clientContext[CUSTOM_AGENT_ID_MARKER] && !clientContext[REMOTE_AGENT_ID_MARKER]) {
    clientContext[WORK_MODE_MARKER] = deps.workMode;
  } else {
    delete clientContext[WORK_MODE_MARKER];
  }

  if (typeof input.message === "string") {
    const expanded = expandHeldPastes(input.message).text;
    return {
      ...input,
      message: expanded,
      clientContext,
    } as SendTurnPayload;
  }

  // Answers / non-string messages: attach context only (no turnPolicy).
  return {
    ...input,
    clientContext,
  } as SendTurnPayload;
}

/** Decide turnPolicy for an outbound send given open-turn + queue capability. */
export function resolveTurnPolicy(input: {
  readonly queueEnabled: boolean;
  readonly turnOpen: boolean;
}): "queue" | undefined {
  if (input.queueEnabled && input.turnOpen) return "queue";
  return undefined;
}
