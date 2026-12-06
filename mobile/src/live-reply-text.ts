/**
 * Re-export shared live reply buffer (frame-coalesced publishes).
 * Prefer importing from `@/lib/chat/live-reply-text` in new code.
 */
export {
  __resetLiveReplyTextForTests,
  __setLiveReplyPublishSchedulerForTests,
  absorbContentDelta,
  clearLiveReplyText,
  flushLiveReplyPublish,
  getLiveReplyParts,
  getLiveReplyText,
  getLiveReplyTurnId,
  getLiveReplyVersion,
  pushLiveReplyDelta,
  reconcileLiveReplyWithSnapshot,
  seedLiveReplyParts,
  subscribeLiveReplyText,
  type LiveReplySessionKey,
} from "../../lib/chat/live-reply-text";
