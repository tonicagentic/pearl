import type { AssistantBlock, AssistantMessagePart } from "@/src/assistant-blocks";

export type ThreadTail = {
  conversationId: string | null | undefined;
  messageCount: number;
  userId: string | null;
  running: boolean;
};

/** A running snapshot alone can be an open historical turn, not a send. */
export function isNewThreadSend(
  previous: ThreadTail,
  next: ThreadTail & { userIndex: number; preparing: boolean },
): boolean {
  if (!next.userId || next.userId === previous.userId) return false;
  if (
    previous.conversationId != null &&
    next.conversationId !== previous.conversationId
  ) {
    return false;
  }
  if (next.userIndex < previous.messageCount) return false;
  if (next.preparing) return true;
  // The local preview can be confirmed in the same batch. Require an append
  // to the existing transcript, or a first send on a blank new-chat screen.
  return (
    !previous.running &&
    next.running &&
    next.userIndex === previous.messageCount &&
    (previous.messageCount > 0 || next.conversationId == null)
  );
}

/** Earlier narration must not dismiss the status of a later search. */
export function hasPaintedAnswer(
  parts: readonly AssistantMessagePart[],
  blocks: readonly AssistantBlock[],
  lastTimeline: number,
  running: boolean,
): boolean {
  for (let i = lastTimeline + 1; i < blocks.length; i++) {
    for (const index of blocks[i]!.indices) {
      const part = parts[index];
      if (part?.type === "text") {
        if (running ? /\S+\s/.test(part.text ?? "") : part.text?.trim()) {
          return true;
        }
      } else if (
        part?.type === "image" ||
        part?.type === "file" ||
        part?.type === "data"
      ) {
        return true;
      }
    }
  }
  return false;
}
