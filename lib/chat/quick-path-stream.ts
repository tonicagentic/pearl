import type { QuickConnectionPrompt } from "./connection-prompt.ts";
import type {
  QuickJobHandoffProposal,
  QuickStartedSession,
} from "./job-handoff.ts";
import type { QuickTurn } from "./quick-turns.ts";

export type QuickPathStreamEvent =
  | { readonly type: "text-delta"; readonly delta: string }
  | {
      readonly type: "tool-start";
      readonly toolName: string;
      readonly label: string;
    }
  | {
      readonly type: "tool-end";
      readonly toolName: string;
      readonly label: string;
    }
  | {
      readonly type: "connection-required";
      readonly prompt: QuickConnectionPrompt;
    }
  | {
      readonly type: "job-handoff";
      readonly handoff: QuickJobHandoffProposal;
    }
  | {
      readonly type: "session-started";
      readonly session: QuickStartedSession;
    }
  | { readonly type: "escalate" }
  | {
      readonly type: "done";
      readonly turns: readonly QuickTurn[];
      readonly chatId: string;
      readonly title?: string;
    }
  | { readonly type: "error"; readonly message: string };

function parseLine(line: string): QuickPathStreamEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as QuickPathStreamEvent;
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as { type?: unknown }).type === "string"
    ) {
      return parsed;
    }
  } catch {
    // Ignore malformed lines.
  }
  return null;
}

function handleEvent(
  event: QuickPathStreamEvent,
  handlers: {
    readonly onTextDelta?: (delta: string) => void;
    readonly onToolStatus?: (label: string | null) => void;
    readonly onConnectionRequired?: (prompt: QuickConnectionPrompt) => void;
    readonly onJobHandoff?: (handoff: QuickJobHandoffProposal) => void;
    readonly onSessionStarted?: (session: QuickStartedSession) => void;
    readonly onEscalate?: () => void;
    readonly onDone?: (payload: {
      readonly turns: readonly QuickTurn[];
      readonly chatId: string;
      readonly title?: string;
    }) => void;
    readonly onError?: (message: string) => void;
  },
  state: {
    escalated: boolean;
    donePayload: {
      readonly turns: readonly QuickTurn[];
      readonly chatId: string;
      readonly title?: string;
    } | null;
    errorMessage: string | null;
  },
): void {
  if (event.type === "text-delta") {
    handlers.onTextDelta?.(event.delta);
  } else if (event.type === "tool-start") {
    handlers.onToolStatus?.(event.label);
  } else if (event.type === "tool-end") {
    handlers.onToolStatus?.(null);
  } else if (event.type === "connection-required") {
    handlers.onConnectionRequired?.(event.prompt);
  } else if (event.type === "job-handoff") {
    handlers.onJobHandoff?.(event.handoff);
  } else if (event.type === "session-started") {
    handlers.onSessionStarted?.(event.session);
  } else if (event.type === "escalate") {
    state.escalated = true;
    handlers.onEscalate?.();
  } else if (event.type === "done") {
    state.donePayload = {
      turns: event.turns,
      chatId: event.chatId,
      ...(typeof event.title === "string" ? { title: event.title } : {}),
    };
    handlers.onDone?.(state.donePayload);
  } else if (event.type === "error") {
    state.errorMessage = event.message;
    handlers.onError?.(event.message);
  }
}

/**
 * Consume the quick-path NDJSON stream from `/api/chat/quick`.
 */
export async function readQuickPathStream(
  response: Response,
  handlers: {
    readonly onTextDelta?: (delta: string) => void;
    readonly onToolStatus?: (label: string | null) => void;
    readonly onConnectionRequired?: (prompt: QuickConnectionPrompt) => void;
    readonly onJobHandoff?: (handoff: QuickJobHandoffProposal) => void;
    readonly onSessionStarted?: (session: QuickStartedSession) => void;
    readonly onEscalate?: () => void;
    readonly onDone?: (payload: {
      readonly turns: readonly QuickTurn[];
      readonly chatId: string;
      readonly title?: string;
    }) => void;
    readonly onError?: (message: string) => void;
  } = {},
): Promise<
  | {
      readonly outcome: "answered";
      readonly turns: readonly QuickTurn[];
      readonly chatId: string;
      readonly title?: string;
    }
  | { readonly outcome: "escalate" }
  | { readonly outcome: "error"; readonly message: string }
> {
  if (!response.ok || !response.body) {
    const message = `Quick path failed (${response.status}).`;
    handlers.onError?.(message);
    return { outcome: "error", message };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const state: {
    escalated: boolean;
    donePayload: {
      readonly turns: readonly QuickTurn[];
      readonly chatId: string;
      readonly title?: string;
    } | null;
    errorMessage: string | null;
  } = {
    escalated: false,
    donePayload: null,
    errorMessage: null,
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const event = parseLine(line);
      if (!event) continue;
      handleEvent(event, handlers, state);
    }
  }

  if (buffer.trim()) {
    const event = parseLine(buffer);
    if (event) handleEvent(event, handlers, state);
  }

  if (state.escalated) return { outcome: "escalate" };
  if (state.errorMessage) {
    return { outcome: "error", message: state.errorMessage };
  }
  if (state.donePayload) {
    return {
      outcome: "answered",
      turns: state.donePayload.turns,
      chatId: state.donePayload.chatId,
      ...(state.donePayload.title ? { title: state.donePayload.title } : {}),
    };
  }
  return { outcome: "error", message: "Quick path ended without a reply." };
}
