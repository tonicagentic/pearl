import type { SendTurnPayload } from "eve/client";
import { CHAT_ID_MARKER, PROJECT_ID_MARKER } from "../../../lib/agent-mode-context";
import { expandHeldPastes } from "../../../lib/chat/large-paste";

export type PrepareSendDeps = {
  readonly projectId: string | null;
  readonly chatId: string | null;
  readonly context: Record<string, string>;
};

/** Preserve picker, agent and temporary-mode decisions from submission time.
 * Only the new chat/project binding should change after waiting for prepare. */
export function enrichPrepareSendPayload(
  input: SendTurnPayload,
  deps: PrepareSendDeps,
): SendTurnPayload {
  const clientContext = {
    ...((input.clientContext as Record<string, string> | undefined) ?? {}),
    ...deps.context,
    ...(deps.chatId ? { [CHAT_ID_MARKER]: deps.chatId } : {}),
    ...(deps.projectId ? { [PROJECT_ID_MARKER]: deps.projectId } : {}),
  };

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
