/**
 * Pure ownership rules for pending-message auto-send on chat-screen.
 * Mirrors the guards around `autoSentPendingFor` / `retry:${chatId}`.
 */

function shouldAutoSendEmptyStore(input: {
  readonly pendingMessage: string | null;
  readonly activeChatId: string | null;
  readonly status: "idle" | "busy" | "resuming";
  readonly eventsLength: number;
  readonly messagesLength: number;
  readonly hasSession: boolean;
  readonly quickTurnsLength: number;
  readonly alreadySentFor: string | null;
}): boolean {
  if (!input.pendingMessage || !input.activeChatId) return false;
  if (input.status === "busy" || input.status === "resuming") return false;
  if (input.eventsLength > 0 || input.messagesLength > 0 || input.hasSession) {
    return false;
  }
  if (input.quickTurnsLength > 0) return false;
  if (input.alreadySentFor === input.activeChatId) return false;
  return true;
}

function shouldQuietRetryPending(input: {
  readonly pendingMessage: string | null;
  readonly activeChatId: string | null;
  readonly hasLocalSend: boolean;
  readonly offline: boolean;
  readonly hasDeliveryConsumed: boolean;
  readonly alreadyRetriedFor: string | null;
}): boolean {
  if (!input.pendingMessage || !input.activeChatId) return false;
  if (input.hasLocalSend) return false;
  if (input.offline) return false;
  if (input.hasDeliveryConsumed) return false;
  const key = `retry:${input.activeChatId}`;
  if (input.alreadyRetriedFor === key) return false;
  return true;
}

describe("pending message auto-send guards", () => {
  test("sends once on an empty store with a durable pending marker", () => {
    expect(
      shouldAutoSendEmptyStore({
        pendingMessage: "Carry this out",
        activeChatId: "chat-1",
        status: "idle",
        eventsLength: 0,
        messagesLength: 0,
        hasSession: false,
        quickTurnsLength: 0,
        alreadySentFor: null,
      }),
    ).toBe(true);
  });

  test("skips when quickTurns already paint the transcript", () => {
    expect(
      shouldAutoSendEmptyStore({
        pendingMessage: "Hi",
        activeChatId: "chat-1",
        status: "idle",
        eventsLength: 0,
        messagesLength: 0,
        hasSession: false,
        quickTurnsLength: 2,
        alreadySentFor: null,
      }),
    ).toBe(false);
  });

  test("skips when already auto-sent for this chat id", () => {
    expect(
      shouldAutoSendEmptyStore({
        pendingMessage: "Hi",
        activeChatId: "chat-1",
        status: "idle",
        eventsLength: 0,
        messagesLength: 0,
        hasSession: false,
        quickTurnsLength: 0,
        alreadySentFor: "chat-1",
      }),
    ).toBe(false);
  });

  test("skips empty-store send when history or a session already exists", () => {
    expect(
      shouldAutoSendEmptyStore({
        pendingMessage: "Hi",
        activeChatId: "chat-1",
        status: "idle",
        eventsLength: 3,
        messagesLength: 0,
        hasSession: false,
        quickTurnsLength: 0,
        alreadySentFor: null,
      }),
    ).toBe(false);
  });

  test("quiet retry only when pending, online, and not yet consumed", () => {
    expect(
      shouldQuietRetryPending({
        pendingMessage: "Hi",
        activeChatId: "chat-1",
        hasLocalSend: false,
        offline: false,
        hasDeliveryConsumed: false,
        alreadyRetriedFor: null,
      }),
    ).toBe(true);
    expect(
      shouldQuietRetryPending({
        pendingMessage: "Hi",
        activeChatId: "chat-1",
        hasLocalSend: false,
        offline: false,
        hasDeliveryConsumed: false,
        alreadyRetriedFor: "retry:chat-1",
      }),
    ).toBe(false);
  });
});
