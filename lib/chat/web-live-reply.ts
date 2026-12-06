/**
 * Web chat live-reply session key. One active thread at a time — StreamingMarkdownText
 * and AssistantThinking subscribe via this key. Cleared on chat switch / settle.
 */

import {
  clearLiveReplyText,
  flushLiveReplyPublish,
  getLiveReplyParts,
  getLiveReplyText,
  getLiveReplyVersion,
  pushLiveReplyDelta,
  subscribeLiveReplyText,
  type LiveReplySessionKey,
} from "@/lib/chat/live-reply-text";

/** Stable key for the active web chat runtime. */
export const webLiveReplyKey: LiveReplySessionKey = { id: "web-active-chat" };

export function absorbWebContentDelta(event: {
  readonly turnId?: string;
  readonly partId: string;
  readonly kind?: string;
  readonly delta: string;
}): void {
  pushLiveReplyDelta(webLiveReplyKey, event);
}

export function flushWebLiveReply(): void {
  flushLiveReplyPublish(webLiveReplyKey);
}

export function clearWebLiveReply(): void {
  clearLiveReplyText(webLiveReplyKey);
}

export function getWebLiveReplyText(): string {
  return getLiveReplyText(webLiveReplyKey);
}

export function getWebLiveReplyVersion(): number {
  return getLiveReplyVersion(webLiveReplyKey);
}

export function subscribeWebLiveReply(listener: () => void): () => void {
  return subscribeLiveReplyText(webLiveReplyKey, listener);
}

export function getWebLiveReplyParts() {
  return getLiveReplyParts(webLiveReplyKey);
}
