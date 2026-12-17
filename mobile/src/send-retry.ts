import type { SessionStore } from "eve/client";
import { isEveSessionInactive } from "../../lib/chat/eve-session-recovery";
import { reconnectSession } from "./chat/session-reconnect";
import { SendDenied, sendRequest } from "./chat/send-request";
import { isBillingDenial, paidActionMessage, type PaidActionGate } from "./chat/paid-action";
import { shouldRestoreUnsentDraft } from "./send-feedback";
import type { ExpectedReply } from "../../lib/chat/empty-turn";

const SEND_BACKOFF_MS = [300, 800, 1_600] as const;
const WAIT_CONSUMED_MS = 8_000;
const WAIT_POLL_MS = 200;

type SendInput = Parameters<SessionStore["send"]>[0];

/** The typed reply on an answers-only payload. A live question keeps `answers`. */
function answersOnlyText(payload: SendInput): string | null {
  if (!("answers" in payload) || !payload.answers?.length) return null;
  if ("message" in payload && payload.message !== undefined) return null;
  for (const answer of payload.answers) {
    if (typeof answer.text === "string" && answer.text.trim()) return answer.text.trim();
  }
  return null;
}

function messageInsteadOfAnswers(payload: SendInput, message: string): SendInput {
  if (!("answers" in payload)) return { ...payload, message };
  const { answers: _dropped, ...rest } = payload;
  return { ...rest, message };
}

export type SendRetryContext = {
  readonly store: SessionStore;
  readonly wasSendPrepared: (source: SessionStore) => boolean;
  readonly recoverDeadSession: (source: SessionStore) => boolean;
  readonly clearSessionRecovery: (source: SessionStore) => void;
  readonly clearPendingMessage: (source: SessionStore, reason?: "denied") => void;
  readonly offline: boolean;
  readonly gate: PaidActionGate;
};

export type SendRetryResult =
  | { readonly outcome: "accepted"; readonly deliveryId?: string }
  | { readonly outcome: "failed"; readonly message: string; readonly uncertain: boolean; readonly blocked?: boolean };

function isSessionNotReady(error: unknown): boolean {
  // A transport error after prepare is ambiguous, even when marked retryable.
  return (error as { code?: unknown } | null)?.code === "session_not_ready";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForDeliveryConsumed(
  store: SessionStore,
  eventBaseline: number,
  timeoutMs: number,
  deliveryId?: string,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const accepted = store.snapshot.events
      .slice(eventBaseline)
      .some((event) => event.type === "delivery.consumed" &&
        (deliveryId === undefined || event.data.deliveryId === deliveryId));
    if (accepted) return true;
    await sleep(WAIT_POLL_MS);
  }
  return store.snapshot.events
    .slice(eventBaseline)
    .some((event) => event.type === "delivery.consumed" &&
      (deliveryId === undefined || event.data.deliveryId === deliveryId));
}

/**
 * Quiet send ladder: retry when nothing left the device; reconnect and wait
 * when delivery may already be accepted; one newSession for inactive sessions.
 */
export async function sendWithRetry(
  ctx: SendRetryContext,
  payload: SendInput,
  options: {
    readonly eventBaseline: number;
    readonly requestKey?: object;
    readonly kind?: "chat" | "job";
    /** Capture identity before waiting for consumption (queued sends may wait). */
    readonly onAccepted?: (receipt: ExpectedReply) => void;
  } = { eventBaseline: 0 },
): Promise<SendRetryResult> {
  const { store } = ctx;
  if (options.requestKey) sendRequest(payload, options.requestKey, options.kind);
  let attempt = 0;
  let recovered = false;
  let convertedAnswers = false;
  let nextPayload = payload;
  let eventBaseline = options.eventBaseline;

  const denied = (): SendRetryResult => {
    ctx.clearPendingMessage(store, "denied");
    void ctx.gate.refresh("denied");
    return { outcome: "failed", message: paidActionMessage.billing, uncertain: false, blocked: true };
  };

  while (attempt <= SEND_BACKOFF_MS.length) {
    if (attempt > 0) {
      await sleep(SEND_BACKOFF_MS[attempt - 1] ?? SEND_BACKOFF_MS.at(-1)!);
    }

    const block = ctx.offline ? "offline" : ctx.gate.getBlock();
    if (block) {
      // There is no offline outbox for turns. Never wait here for a reconnect.
      return { outcome: "failed", message: paidActionMessage[block], uncertain: false, blocked: true };
    }

    const priorError = store.snapshot.error;
    const hasNewDenial = () =>
      store.snapshot.error !== priorError && isBillingDenial(store.snapshot.error);
    if (!store.snapshot.session && !convertedAnswers) {
      const text = answersOnlyText(nextPayload);
      if (text) {
        nextPayload = messageInsteadOfAnswers(nextPayload, text);
        convertedAnswers = true;
      }
    }
    try {
      // Never cancel() to clear orphan busy — that reopens the stream and
      // restarts AgentStreamFollower. Observation release handles idle.
      const delivery = await store.send(nextPayload);

      if (!delivery?.deliveryId && hasNewDenial()) return denied();
      if (
        !delivery?.deliveryId &&
        shouldRestoreUnsentDraft(
          store.snapshot.error,
          ctx.wasSendPrepared(store),
        )
      ) {
        attempt += 1;
        continue;
      }

      if (
        !delivery?.deliveryId &&
        isEveSessionInactive(store.snapshot.error) &&
        !recovered &&
        ctx.recoverDeadSession(store)
      ) {
        recovered = true;
        eventBaseline = 0;
        attempt += 1;
        continue;
      }

      const deliveryId =
        typeof delivery?.deliveryId === "string"
          ? delivery.deliveryId
          : undefined;

      if (deliveryId) {
        options.onAccepted?.({ sessionId: delivery.sessionId, deliveryId });
        ctx.clearPendingMessage(store);
        // A queued receipt is accepted but deliberately not consumed until
        // the preceding turn ends. Do not time it out or reconnect/resend it.
        if (nextPayload.turnPolicy === "queue") {
          ctx.clearSessionRecovery(store);
          return { outcome: "accepted", deliveryId };
        }
        const consumed = await waitForDeliveryConsumed(
          store,
          eventBaseline,
          WAIT_CONSUMED_MS,
          deliveryId,
        );
        if (!consumed) {
          await reconnectSession(store, { offline: ctx.gate.getBlock() === "offline" });
          // The receipt is authoritative. A slow stream is not permission
          // to post this delivery again, even on an explicit retry.
        }
        ctx.clearSessionRecovery(store);
        return { outcome: "accepted", deliveryId };
      }

      // No deliveryId — may still have been accepted; reconnect and wait.
      await reconnectSession(store, { offline: ctx.gate.getBlock() === "offline" });
      const consumed = await waitForDeliveryConsumed(
        store,
        eventBaseline,
        WAIT_CONSUMED_MS,
      );
      if (consumed) {
        ctx.clearPendingMessage(store);
        ctx.clearSessionRecovery(store);
        return { outcome: "accepted" };
      }

      if (!ctx.wasSendPrepared(store) || isSessionNotReady(store.snapshot.error)) {
        attempt += 1;
        continue;
      }

      return {
        outcome: "failed",
        uncertain: true,
        message: "Couldn't confirm delivery. Your message is still here.",
      };
    } catch (cause) {
      if (isBillingDenial(cause) || hasNewDenial()) return denied();
      if (cause instanceof SendDenied) {
        return { outcome: "failed", uncertain: false, message: cause.message };
      }
      if (
        !convertedAnswers &&
        cause instanceof Error &&
        cause.message === "Cannot answer before the session starts."
      ) {
        const text = answersOnlyText(nextPayload);
        if (text) {
          nextPayload = messageInsteadOfAnswers(nextPayload, text);
          convertedAnswers = true;
          attempt += 1;
          continue;
        }
      }
      if (
        (isEveSessionInactive(cause) ||
          isEveSessionInactive(store.snapshot.error)) &&
        !recovered &&
        ctx.recoverDeadSession(store)
      ) {
        recovered = true;
        eventBaseline = 0;
        attempt += 1;
        continue;
      }

      if (!ctx.wasSendPrepared(store) || isSessionNotReady(cause)) {
        attempt += 1;
        continue;
      }

      return {
        outcome: "failed",
        uncertain: true,
        message:
          cause instanceof Error
            ? cause.message
            : "Couldn't reach Pearl. Your message is still here.",
      };
    }
  }

  return {
    outcome: "failed",
    uncertain: ctx.wasSendPrepared(store),
    message: "Couldn't reach Pearl. Your message is still here.",
  };
}
