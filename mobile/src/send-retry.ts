import type { SessionStore } from "eve/client";
import { isEveSessionInactive } from "../../lib/chat/eve-session-recovery";
import { inactiveWriter } from "./chat/session-recovery";
import { reconnectSession } from "./chat/session-reconnect";
import { protectPrewarm } from "./chat/intent-prewarm";
import { SendDenied, sendRequest } from "./chat/send-request";
import { isBillingDenial, paidActionMessage, type PaidActionGate } from "./chat/paid-action";
import { canAnswerNow, typedQuestionReply, type AnswerSource } from "./composer-hitl";
import type { ExpectedReply } from "../../lib/chat/empty-turn";

const SEND_BACKOFF_MS = [300, 800, 1_600] as const;
const WAIT_CONSUMED_MS = 8_000;
const WAIT_POLL_MS = 200;

type SendInput = Parameters<SessionStore["send"]>[0];

export type SendRetryContext = {
  readonly store: SessionStore;
  readonly wasSendPrepared: (source: SessionStore) => boolean;
  readonly recoverDeadSession: (source: SessionStore) => boolean | Promise<boolean>;
  readonly clearSessionRecovery: (source: SessionStore) => void;
  readonly clearPendingMessage: (source: SessionStore, reason?: "denied") => void;
  readonly offline: boolean;
  readonly gate: PaidActionGate;
  readonly isCurrent?: () => boolean;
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
  receipt: ExpectedReply,
): Promise<boolean> {
  const deadline = Date.now() + WAIT_CONSUMED_MS;
  while (store.snapshot.session?.sessionId === receipt.sessionId) {
    if (store.snapshot.events.slice(eventBaseline).some((event) =>
      (event.type === "delivery.consumed" || event.type === "delivery.settled") &&
      event.data.deliveryId === receipt.deliveryId)) return true;
    if (inactiveWriter(store.snapshot) || Date.now() >= deadline) break;
    await sleep(WAIT_POLL_MS);
  }
  return false;
}

type SendOptions = {
  readonly eventBaseline: number;
  readonly requestKey?: object;
  readonly kind?: "chat" | "job";
  readonly answerSource?: AnswerSource;
  readonly onRecovered?: () => void;
  /** Capture identity before waiting for consumption (queued sends may wait). */
  readonly onAccepted?: (receipt: ExpectedReply) => void;
};

const expired = {
  outcome: "failed", uncertain: false,
  message: "This request is no longer active. Please ask Pearl again.",
} as const;
const unsent = {
  outcome: "failed", uncertain: false,
  message: "Couldn't reach Pearl. Your message is still here.",
} as const;
const uncertain = {
  outcome: "failed", uncertain: true,
  message: "Couldn't confirm delivery. Your message is still here.",
} as const;

/**
 * Retry only before dispatch or on explicit rejection. A timeout, stream
 * error or missing receipt is not evidence that the POST failed.
 */
export async function sendWithRetry(
  ctx: SendRetryContext,
  payload: SendInput,
  options: SendOptions = { eventBaseline: 0 },
): Promise<SendRetryResult> {
  const release = protectPrewarm(ctx.store);
  try {
    return await dispatch(ctx, payload, options);
  } finally {
    release();
  }
}

async function dispatch(
  ctx: SendRetryContext,
  payload: SendInput,
  options: SendOptions,
): Promise<SendRetryResult> {
  const { store } = ctx;
  const { answerSource } = options;
  const request = sendRequest(payload, options.requestKey, options.kind);
  if (request.receipt) {
    options.onAccepted?.(request.receipt);
    return { outcome: "accepted", deliveryId: request.receipt.deliveryId };
  }
  if (request.uncertainWriter !== undefined &&
      request.uncertainWriter !== (store.snapshot.session?.sessionId ?? null)) return uncertain;
  const reply = typedQuestionReply(payload, answerSource?.pending);
  if (reply) request.replyText = reply;
  const answerSession = answerSource ? answerSource.sessionId : store.snapshot.session?.sessionId;
  let attempt = 0;
  let recovered = false;
  let nextPayload = payload;
  let eventBaseline = options.eventBaseline;
  let writer = store.snapshot.session?.sessionId;
  let rejected = false;

  const restoreDraft = () => {
    // A known rejection can leave the local pending marker set by onError.
    // Do not let it disable the composer after restoring a sendable draft.
    if (rejected && store.snapshot.session?.sessionId === writer) ctx.clearPendingMessage(store);
    return unsent;
  };

  const convertReply = () => {
    if (!reply) return false;
    const { answers: _answers, ...rest } = payload;
    nextPayload = { ...rest, message: reply };
    sendRequest(nextPayload, payload);
    return true;
  };

  const recoverForRetry = async (sessionId: string) => {
    if (recovered || request.uncertainWriter !== undefined ||
        store.snapshot.session?.sessionId !== sessionId || ctx.isCurrent?.() === false ||
        !await ctx.recoverDeadSession(store)) return false;
    recovered = true;
    // Retire the writer even for a decision. Only a standalone free-text
    // reply can cross the session boundary; never post the old answer again.
    if (nextPayload.answers && !convertReply()) return false;
    writer = store.snapshot.session?.sessionId;
    eventBaseline = 0;
    options.onRecovered?.();
    return true;
  };

  while (attempt <= SEND_BACKOFF_MS.length) {
    if (attempt > 0) {
      await sleep(SEND_BACKOFF_MS[attempt - 1] ?? SEND_BACKOFF_MS.at(-1)!);
    }

    const block = ctx.offline ? "offline" : ctx.gate.getBlock();
    if (block) {
      // There is no offline outbox for turns. Never wait here for a reconnect.
      return { ...restoreDraft(), message: paidActionMessage[block], blocked: true };
    }

    if (ctx.isCurrent?.() === false) return unsent;
    const sessionId = store.snapshot.session?.sessionId;
    if (nextPayload.answers && sessionId && sessionId !== answerSession) return expired;
    if (!nextPayload.answers && writer && sessionId !== writer) return unsent;
    writer ??= sessionId;
    if (sessionId && inactiveWriter(store.snapshot)) {
      if (!await recoverForRetry(sessionId)) return nextPayload.answers ? expired : unsent;
      continue;
    }
    if (nextPayload.answers) {
      if (!sessionId) {
        if (!convertReply()) return expired;
      } else if (!canAnswerNow(store.snapshot, nextPayload, answerSource)) {
        return expired;
      }
    }

    const priorError = store.snapshot.error;
    let delivery: Awaited<ReturnType<SessionStore["send"]>> | undefined;
    let cause: unknown;
    try {
      delivery = await store.send(nextPayload);
      // Only a rejection of this submission proves it failed. A snapshot
      // error after preparation can be from the concurrent read stream.
      if (!delivery?.deliveryId && store.snapshot.error !== priorError &&
          (!ctx.wasSendPrepared(store) || isBillingDenial(store.snapshot.error))) {
        cause = store.snapshot.error;
      }
    } catch (error) {
      // A concurrent stream failure cannot override a transport timeout.
      cause = error;
    }

    if (delivery?.deliveryId) {
      const { deliveryId } = delivery;
      const receipt = { sessionId: delivery.sessionId, deliveryId };
      request.receipt = receipt;
      options.onAccepted?.(receipt);
      if (!store.snapshot.session || store.snapshot.session.sessionId === receipt.sessionId) {
        ctx.clearPendingMessage(store);
        ctx.clearSessionRecovery(store);
      }
      // Queued messages wait behind another turn. Answers can settle without
      // ever producing delivery.consumed. Neither should delay the composer.
      if (!nextPayload.answers && nextPayload.turnPolicy !== "queue" &&
          !await waitForDeliveryConsumed(store, eventBaseline, receipt) &&
          store.snapshot.session?.sessionId === receipt.sessionId && !inactiveWriter(store.snapshot) &&
          ctx.isCurrent?.() !== false) {
        await reconnectSession(store, { offline: ctx.gate.getBlock() === "offline" }).catch(() => {});
      }
      return { outcome: "accepted", deliveryId };
    }

    if (isBillingDenial(cause)) {
      ctx.clearPendingMessage(store, "denied");
      void ctx.gate.refresh("denied");
      return { outcome: "failed", message: paidActionMessage.billing, uncertain: false, blocked: true };
    }
    if (cause instanceof SendDenied) return { ...restoreDraft(), message: cause.message };
    if (isSessionNotReady(cause)) {
      rejected = true;
      attempt += 1;
      continue;
    }
    if (isEveSessionInactive(cause)) {
      rejected = true;
      if (!sessionId || !await recoverForRetry(sessionId)) return nextPayload.answers ? expired : restoreDraft();
      continue;
    }
    if (nextPayload.answers && cause instanceof Error &&
        cause.message === "Cannot answer before the session starts.") {
      if (store.snapshot.session || !reply) return expired;
      continue;
    }
    if ((cause && !ctx.wasSendPrepared(store)) ||
        (cause instanceof Error && cause.message === "eve session is resuming.")) {
      attempt += 1;
      continue;
    }

    // No receipt: let the stream reconcile the original submission. Neither
    // a failed reconnect nor an unrelated delivery authorizes a second POST.
    request.uncertainWriter = sessionId ?? store.snapshot.session?.sessionId ?? null;
    if (store.snapshot.session && ctx.isCurrent?.() !== false) {
      void reconnectSession(store, { offline: ctx.gate.getBlock() === "offline" }).catch(() => {});
    }
    return uncertain;
  }
  return restoreDraft();
}
