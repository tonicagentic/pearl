import { randomUUID } from "expo-crypto";
import type { ClientSessionState, SendTurnPayload } from "eve/client";
import type { ExpectedReply } from "../../../lib/chat/empty-turn";
import type { WorkMode } from "../../../lib/work-mode";
import { pendingMessageLabel } from "../message-projection";

type Target = {
  readonly chatId: string | null;
  readonly projectId: string | null;
  readonly builtinSpecialistKey: string | null;
  readonly workMode?: WorkMode;
  readonly session?: ClientSessionState;
  readonly expectedSessionId?: string | null;
};

type SendRequest = {
  readonly requestId: string;
  readonly kind: "chat" | "job";
  replyText?: string;
  receipt?: ExpectedReply;
  /** null means the cold POST returned no writer; undefined means no ambiguous POST. */
  uncertainWriter?: string | null;
  target?: Target;
};

// eve passes the original input to prepareSend. A manual resend rebuilds it,
// but still owns the same preview. Neither identifier goes into model context.
const requests = new WeakMap<object, SendRequest>();

export function needsDraftReview(key: object, sessionId: string | undefined) {
  const writer = requests.get(key)?.uncertainWriter;
  return writer !== undefined && writer !== (sessionId ?? null);
}

export function sendRequest(
  input: object,
  key = input,
  kind: SendRequest["kind"] = "chat",
): SendRequest {
  const request = requests.get(key) ?? { requestId: randomUUID(), kind };
  requests.set(key, request);
  requests.set(input, request);
  return request;
}

/** The preparation receipt fingerprints the message as well as the target.
 * A typed answer and its recovered message must use the same pending label. */
export function preparationMessage(input: SendTurnPayload): string {
  return requests.get(input)?.replyText ?? pendingMessageLabel(input.message);
}

/** The server fingerprints the original target. After the first prepare,
 * the store may already have a chat id, but a replay must still use null. */
export function preparationTarget(input: object, target: Target) {
  const request = sendRequest(input);
  const original = request.target ??= target;
  return {
    ...original,
    requestId: request.requestId,
    ...(original.chatId ? {} : { kind: request.kind }),
  };
}

/** Definitive preparation denials must not be retried as transient failures. */
export class SendDenied extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
