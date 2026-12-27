import type { SessionStoreSnapshot, SessionStreamEvent } from "eve/client";
import {
  activeTurn, calls, conversation, delivery, emptySessionView, foldEvents,
  openInteractions, parts, session,
  type DeliveryObservation, type SessionView, type TurnObservation,
} from "eve/events";
import { hasVisibleToolDeliverable } from "./visible-tool-deliverable.ts";

export const EMPTY_REPLY_NOTICE =
  "Pearl didn’t return a reply. Check any actions it took before trying again, or ask a follow-up.";

/** Structural observations keep web/mobile's separate eve instances isolated. */
export type ReplySnapshot = Pick<SessionStoreSnapshot, "events" | "status" | "session"> & {
  readonly received?: DeliveryObservation;
  readonly expectedTurn?: Pick<TurnObservation, "status" | "outcome" | "error">;
  readonly hasOpenTurn: boolean;
  readonly sessionEnded: boolean;
};

/** A receipt belongs to one session, even when a SessionStore is reused. */
export type ExpectedReply = {
  readonly sessionId: string;
  readonly deliveryId: string;
};

export type ExpectedReplyState = "pending" | "answered" | "empty" | "ended";

type TurnReply = "answered" | "empty" | "unknown";
const text = (value: unknown) => typeof value === "string" && value.trim().length > 0;

function isUserMessage(received: DeliveryObservation | undefined): boolean {
  return received?.parts?.some((part) => part.kind === "file" || (
    part.kind === "text" && text(part.text)
  )) ?? false;
}

function isBackgroundDelivery(source: DeliveryObservation["source"]): boolean {
  return source !== undefined && (!("channel" in source) || !!source.scheduleId || !!source.hook);
}

function turnReply(view: SessionView, events: readonly SessionStreamEvent[], turnId: string): TurnReply {
  const content = parts(view, { turnId });
  if (content.some((part) => part.phase === "reply" && !part.interrupted && (
    (part.kind === "text" && text(part.value)) ||
    (part.kind === "file" && part.value != null)
  )) || calls(view, { turnId }).some(hasVisibleToolDeliverable)) return "answered";

  // Cropped history or a withheld answer is not proof of an empty reply.
  const settled = events.findLast((event) =>
    event.type === "turn.settled" && event.data.turnId === turnId);
  if (content.some((part) => part.phase === "reply" && part.valueRef && part.value == null)) return "unknown";
  if (settled?.type === "turn.settled" && settled.data.reply?.some((id) =>
    !content.some((part) => part.partId === id))) return "unknown";
  return "empty";
}

/**
 * Reopening a chat has no in-memory send receipt. Recover only the selected tail
 * turn whose trigger can be proved to be a real, direct hosted user message.
 * A later synthetic/quiet turn cannot inherit an older user's expectation.
 */
export function latestEmptyReply(events: readonly SessionStreamEvent[]): string | undefined {
  if (events.at(-1)?.meta?.endOfLine !== true) return;
  const view = foldEvents(emptySessionView(), events);
  if (activeTurn(view) || openInteractions(view).length || session(view).outcome === "failed") return;
  const latest = conversation(view).at(-1);
  if (latest?.status !== "settled" || latest.outcome !== "completed" || latest.error) return;
  const started = events.findLast((event) =>
    event.type === "turn.started" && event.data.turnId === latest.turnId);
  if (started?.type !== "turn.started" || !started.data.cause || !("deliveryId" in started.data.cause)) return;
  const received = delivery(view, started.data.cause.deliveryId);
  if (
    !received || received.turnId !== latest.turnId || !isUserMessage(received) ||
    !["user", "local-dev"].includes(received.principal?.type ?? "") ||
    !received.source || !("channel" in received.source) ||
    !["channel:eve", "eve"].includes(received.source.channel) || isBackgroundDelivery(received.source)
  ) return;
  if (turnReply(view, events, latest.turnId) === "empty") return latest.turnId;
}

/**
 * Diagnose only this delivery's committed turn. Transport idle/resuming and
 * historical settlements are not proof that an expected reply is missing.
 * Keep empty receipts observable: a later matching assistant row clears them.
 */
export function expectedReplyState(
  snapshot: ReplySnapshot,
  expected: ExpectedReply | undefined,
): ExpectedReplyState {
  if (!expected) return "pending";
  if (snapshot.session?.sessionId !== expected.sessionId) return "ended";
  if (snapshot.status === "resuming") return "pending";

  const received = snapshot.received;
  const turnId = received?.turnId;
  if (turnId === undefined) {
    return received?.status === "settled" || snapshot.sessionEnded
      ? "ended"
      : "pending";
  }
  const expectedTurn = snapshot.expectedTurn;
  if (expectedTurn?.status !== "settled") {
    return snapshot.sessionEnded ? "ended" : "pending";
  }
  // Failures/cancellation have their own error surfaces; do not invite resend.
  if (expectedTurn.outcome !== "completed" || expectedTurn.error ||
      !isUserMessage(received) || isBackgroundDelivery(received?.source)) return "ended";
  if (snapshot.events.at(-1)?.meta?.endOfLine !== true) return "pending";
  // Fold with the same eve instance as the selectors above (web and Expo may
  // load separate instances). Only do this once terminal evidence is available.
  const view = foldEvents(emptySessionView(), snapshot.events);
  const reply = turnReply(view, snapshot.events, turnId);
  if (reply === "empty" && (snapshot.status === "busy" || snapshot.hasOpenTurn || openInteractions(view).length)) {
    return "pending";
  }
  return reply === "unknown" ? "ended" : reply;
}
