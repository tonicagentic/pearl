import type { PearlLane } from "@/lib/pearl-lane";
import {
  classifyPearlHeuristic,
  laneNeedsAnalysisSurface,
  laneNeedsImageSurface,
  laneNeedsToolSurface,
} from "@/lib/pearl-lane";

type HistoryMessage = {
  readonly role?: string;
  readonly content?: unknown;
  readonly kind?: unknown;
};

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const part of content) {
    if (
      part &&
      typeof part === "object" &&
      part.type === "text" &&
      typeof (part as { text?: unknown }).text === "string"
    ) {
      parts.push((part as { text: string }).text);
    } else if (typeof part === "string") {
      parts.push(part);
    }
  }
  return parts.join("\n");
}

function isUserInput(message: HistoryMessage): boolean {
  if (message.role !== "user") return false;
  if (message.kind !== undefined) return message.kind === "user";
  return !messageText(message.content).startsWith("Client context:");
}

function hasMedia(content: unknown): boolean {
  return (
    Array.isArray(content) &&
    content.some((part) => typeof part !== "string" && part?.type !== "text")
  );
}

export function latestUserTextFromMessages(
  messages: readonly HistoryMessage[],
): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (isUserInput(message)) return messageText(message.content).trim();
  }
  return "";
}

/** Tool names, not tool outputs: results can contain arbitrary third-party
 * text and shouldn't decide which instructions to add to the prompt. */
export function currentToolNames(messages: readonly HistoryMessage[]): string[] {
  const names = new Set<string>();
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (isUserInput(message)) break;
    if (!Array.isArray(message.content)) continue;
    for (const part of message.content) {
      if ((part?.type === "tool-result" || part?.type === "tool-call") &&
          typeof part.toolName === "string") names.add(part.toolName);
    }
  }
  return [...names];
}

// Positive matches only: a short voice turn may still be a proof, a personal
// reflection or an elliptical request to continue a previous tool operation.
function selfContained(text: string): boolean {
  if (text.length > 96 || /[\r\n]/.test(text)) return false;
  const value = text.toLowerCase().replaceAll("’", "'").replace(/[?!.]$/, "");
  if (/\b(it|this|that|these|those|they|them|its|my|our|their|your|above|same|and|or|why|which|here|there|previous|last|first|second|next|again|country|document|email|letter|file)\b/.test(value)) {
    return false;
  }
  return (
    /^(?:hi|hey|hello|good (?:morning|afternoon|evening))(?:,? pearl)?$/.test(value) ||
    /^(?:(?:say|reply with) exactly:? [a-z0-9-]+|say hello)$/.test(value) ||
    /^(?:what(?:'s| is) |calculate )?\d{1,5}(?:\.\d{1,2})? *(?:[+*/×÷-]|plus|minus|times) *\d{1,5}(?:\.\d{1,2})?$/.test(value) ||
    /^what(?:'s| is) the (?:capital|currency) of [a-z]+(?: [a-z]+){0,2}$/.test(value) ||
    /^[Ww]ho wrote [A-Z][a-z]+(?: [A-Z][a-z]+){0,2}\??$/.test(text) ||
    /^how many (?:seconds|minutes|hours|days|months) (?:are )?in (?:a|an|one|\d{1,3}) (?:minutes?|hours?|days?|weeks?|years?)$/.test(value)
  );
}

/** Re-evaluate the latest input after steering; never slice model history. */
export function turnSignals(messages: readonly HistoryMessage[]) {
  let text: string | undefined;
  let continuation = false;
  let workspace = false;
  let previousTool = false;
  let previousInput: HistoryMessage | undefined;
  let media = false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (isUserInput(message)) {
      if (text !== undefined) {
        previousInput = message;
        break;
      }
      text = messageText(message.content).trim();
      media = hasMedia(message.content);
    } else if (
      message.role === "user" &&
      (message.kind === "context.instruction" || message.kind === undefined)
    ) {
      const context = messageText(message.content);
      workspace ||= /"eve(?:ProjectId|CustomAgentId|RemoteAgentId|BuiltinSpecialist)"\s*:\s*"[^"]+"|"eveAgentMode"\s*:\s*"plan"/.test(context);
    } else if (
      message.role === "tool" ||
      message.role === "assistant" ||
      message.kind === "task.result" ||
      message.kind === "execution.continuation" ||
      message.kind === "execution.retry"
    ) {
      if (text === undefined) continuation = true;
      previousTool ||=
        message.role === "tool" ||
        (Array.isArray(message.content) &&
          message.content.some((part) => part?.type === "tool-call"));
    }
  }

  const seed = text ?? "";
  const lane = classifyPearlHeuristic(seed);
  const simple =
    !media && !workspace && !continuation && lane === "voice" && selfContained(seed);
  if (simple) return { simple, lane };

  if (!previousTool && previousInput) {
    const previousLane = classifyPearlHeuristic(messageText(previousInput.content));
    previousTool =
      previousLane === "tools" ||
      previousLane === "analysis" ||
      hasMedia(previousInput.content);
  }
  // A reply such as “the second one” or “make it blue” can refer to tools
  // from the previous turn. null opens all surfaces; approval gates still run.
  const needsContext =
    media || continuation || workspace || previousTool ||
    /^(?:yes|no|why|again|continue|do it|go ahead|try again|the (?:first|second|last) one)[.!?]*$/i.test(seed) ||
    /\b(?:what needs (?:my )?attention|forget it|save it|attached pdf|read_attachment)\b/i.test(seed);
  return { simple, lane: needsContext ? null : lane };
}

export function heuristicLaneForMessages(
  messages: readonly HistoryMessage[],
): PearlLane | null {
  return turnSignals(messages).lane;
}

export function shouldExposeToolSurface(
  messages: readonly HistoryMessage[],
): boolean {
  return laneNeedsToolSurface(heuristicLaneForMessages(messages));
}

export function shouldExposeAnalysisSurface(
  messages: readonly HistoryMessage[],
): boolean {
  return laneNeedsAnalysisSurface(heuristicLaneForMessages(messages));
}

export function shouldExposeImageSurface(
  messages: readonly HistoryMessage[],
): boolean {
  const text = latestUserTextFromMessages(messages);
  return laneNeedsImageSurface(heuristicLaneForMessages(messages), text);
}
