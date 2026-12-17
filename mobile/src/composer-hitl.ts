import {
  isTextOnlyPendingQuestion,
  type PendingApproval,
} from "./message-projection";
import type { SendTurnPayload } from "eve/client";
import { openInteractions, type SessionView } from "eve/events";

/** The card the user saw, before project selection, preparation or backoff. */
export type AnswerSource = {
  readonly sessionId: string | undefined;
  readonly pending: PendingApproval | undefined;
};

/** A decision can carry explanatory text. That text is never a standalone turn. */
export function typedQuestionReply(
  payload: SendTurnPayload,
  pending: PendingApproval | undefined,
): string | undefined {
  const answer = payload.answers?.[0];
  if (!answer || payload.answers?.length !== 1 || payload.message !== undefined ||
      answer.optionId !== undefined || pending?.kind !== "question" ||
      pending.requestId !== answer.interactionId || !pending.allowFreeform) return;
  return answer.text?.trim() || undefined;
}

/** The live parent view, not the displayed archive or child transcript, owns responses. */
export function canAnswerNow(
  view: SessionView,
  payload: SendTurnPayload,
  source: AnswerSource | undefined,
): boolean {
  if (!payload.answers?.length || payload.message !== undefined) return false;
  const open = openInteractions(view);
  return payload.answers.every((answer) => {
    const current = open.find((item) => item.interactionId === answer.interactionId);
    if (!current || current.answer || current.request.kind === "sign-in") return false;
    const { request } = current;
    if (source && (source.pending?.requestId !== answer.interactionId ||
        source.pending.kind !== (request.kind === "question" ? "question" : "approval"))) return false;
    if (answer.optionId !== undefined) {
      if (request.options?.length) return request.options.some(({ id }) => id === answer.optionId);
      return request.kind === "approval" && ["approve", "cancel"].includes(answer.optionId);
    }
    return request.kind === "question" && typeof answer.text === "string" &&
      (request.allowFreeform ?? !request.options?.length);
  });
}

/**
 * Free-text ask_question parks answer through the normal composer. While the
 * turn stays open the composer would otherwise show Stop; prefer Send once
 * the user has typed a reply.
 */
export function preferSendOnTextReplyPark(input: {
  readonly textReplyPending: boolean;
  readonly composerEmpty: boolean;
  readonly canSend: boolean;
}): boolean {
  return (
    input.textReplyPending && !input.composerEmpty && input.canSend
  );
}

/**
 * Any HITL wait (approval / choice / auth / text park) should prefer Send as
 * soon as the draft has content so the user can revise or bypass the pause.
 */
export function preferSendOnHitlPending(input: {
  readonly hitlPending: boolean;
  readonly composerEmpty: boolean;
  readonly canSend: boolean;
}): boolean {
  return input.hitlPending && !input.composerEmpty && input.canSend;
}

/**
 * Oldest open text-only question. `getPendingApprovals` is newest-first, so
 * the last text-only entry is the first the person should answer.
 */
export function oldestTextOnlyQuestion(
  pending: readonly PendingApproval[],
): PendingApproval | null {
  const texts = pending.filter(isTextOnlyPendingQuestion);
  if (texts.length === 0) return null;
  return texts[texts.length - 1] ?? null;
}

/** True when composer Send should settle the open text ask via `answers`. */
export function shouldSendTextReplyAnswer(input: {
  readonly onlyTextQuestionsPending: boolean;
  readonly hasAttachments: boolean;
  readonly text: string;
}): boolean {
  return (
    input.onlyTextQuestionsPending &&
    !input.hasAttachments &&
    input.text.trim().length > 0
  );
}

/** Payload for `store.send` when answering a text-only park from the composer. */
export function buildTextReplyAnswerPayload(
  pending: PendingApproval,
  text: string,
): {
  readonly answers: readonly [
    { readonly interactionId: string; readonly text: string },
  ];
} {
  return {
    answers: [
      {
        interactionId: pending.requestId,
        text: text.trim(),
      },
    ],
  };
}

/**
 * Composer trailing control: Send vs Cancel while a turn may still be
 * marked running (paused HITL). Typing during any HITL wait prefers Send.
 */
export function resolveComposerTrailingMode(input: {
  readonly textReplyPending: boolean;
  readonly hitlPending?: boolean;
  readonly composerEmpty: boolean;
  readonly canSend: boolean;
  readonly isRunning: boolean;
  readonly hasVoice: boolean;
  readonly hasSubmission: boolean;
}): {
  readonly showSendOrLive: boolean;
  readonly showCancel: boolean;
} {
  const preferSendWhileRunning =
    preferSendOnTextReplyPark({
      textReplyPending: input.textReplyPending,
      composerEmpty: input.composerEmpty,
      canSend: input.canSend,
    }) ||
    preferSendOnHitlPending({
      hitlPending: input.hitlPending ?? false,
      composerEmpty: input.composerEmpty,
      canSend: input.canSend,
    });
  const showSendOrLive =
    !input.hasSubmission &&
    (!input.isRunning || input.hasVoice || preferSendWhileRunning);
  return {
    showSendOrLive,
    showCancel: !showSendOrLive,
  };
}
