import { randomUUID } from "expo-crypto";
import type { WorkMode } from "../../../lib/work-mode";

type Target = {
  readonly chatId: string | null;
  readonly projectId: string | null;
  readonly builtinSpecialistKey: string | null;
  readonly workMode?: WorkMode;
};

type SendRequest = {
  readonly requestId: string;
  readonly kind: "chat" | "job";
  target?: Target;
};

// eve passes the original input to prepareSend. A manual resend rebuilds it,
// but still owns the same preview. Neither identifier goes into model context.
const requests = new WeakMap<object, SendRequest>();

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
