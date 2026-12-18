/**
 * Scroll offset that pins the list end without eating the glass-header inset
 * on a short thread. When the content below `topInset` still fits in the
 * viewport, stay at 0 so the first bubble rests under the header. Longer
 * threads return the classic end offset so older lines can fade under glass.
 */
export function followEndOffset({
  contentHeight,
  viewportHeight,
  topInset,
}: {
  readonly contentHeight: number;
  readonly viewportHeight: number;
  readonly topInset: number;
}): number {
  if (viewportHeight <= 0) return 0;
  const belowInset = contentHeight - topInset;
  if (belowInset <= viewportHeight) return 0;
  return contentHeight - viewportHeight;
}

type ThreadSize = {
  readonly contentHeight: number;
  readonly viewportHeight: number;
};

type LiveTurn = {
  readonly conversationId?: string | null;
  readonly userId: string | null;
  readonly turnId: string | null;
};

// Content size already includes the measured composer padding. Unlike the
// initial anchor, an explicit jump must reveal even a single line of overflow.
function tailOffset({ contentHeight, viewportHeight }: ThreadSize) {
  return viewportHeight > 0 ? Math.max(0, contentHeight - viewportHeight) : 0;
}

/** Explicit iOS follow. A native scroll echo (even at the end) never opts in. */
export function createThreadFollow(
  scroll: (options: { offset: number; animated: boolean }) => void,
) {
  let turn: LiveTurn | null = null;
  let lastOffset: number | null = null;
  let target = 0;
  let frame: number | null = null;

  function detach() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    lastOffset = null;
  }

  return {
    detach,
    isFollowing: () => lastOffset !== null,
    setTurn(next: LiveTurn | null) {
      // The optimistic row can gain its conversation and eve turn IDs after
      // the tap. Binding them in place is not a new turn.
      if (
        !next ||
        !turn ||
        turn.userId !== next.userId ||
        (turn.conversationId != null &&
          turn.conversationId !== next.conversationId) ||
        (turn.turnId != null && turn.turnId !== next.turnId)
      ) {
        detach();
      }
      turn = next;
    },
    jump(size: ThreadSize, animate: boolean) {
      detach();
      const offset = tailOffset(size);
      if (turn) lastOffset = offset;
      // A native animation to a moving target competes with the next layout.
      scroll({ offset, animated: !turn && animate });
    },
    resize(size: ThreadSize) {
      if (
        lastOffset === null ||
        size.viewportHeight <= 0 ||
        size.contentHeight <= 0
      ) return;
      target = tailOffset(size);
      if (frame !== null || Math.abs(target - lastOffset) < 1) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        if (lastOffset === null || Math.abs(target - lastOffset) < 1) return;
        lastOffset = target;
        scroll({ offset: target, animated: false });
      });
    },
  };
}

/**
 * Temporary bottom runway height below the latest live turn so a newly sent
 * user message can glide cleanly to the top of the viewport (right beneath
 * `topInset`) and let the assistant reply stream downward into open space
 * without pushing the prompt off-screen.
 *
 * As `activeTurnHeight` grows while streaming, the runway shrinks pixel-for-
 * pixel so total scroll height stays calm until the reply fills the viewport,
 * at which point the runway reaches 0 and stays 0.
 */
export function turnRunwayHeight({
  viewportHeight,
  topInset,
  bottomInset,
  activeTurnHeight,
  turnGap = 12,
}: {
  readonly viewportHeight: number;
  readonly topInset: number;
  readonly bottomInset: number;
  readonly activeTurnHeight: number;
  readonly turnGap?: number;
}): number {
  if (viewportHeight <= 0) return 0;
  const usableViewport = Math.max(0, viewportHeight - topInset - bottomInset);
  if (usableViewport <= 0) return 0;
  const occupied = Math.max(0, activeTurnHeight) + Math.max(0, turnGap);
  return Math.max(0, Math.round(usableViewport - occupied));
}

/**
 * True when a newly mounted user bubble belongs to an active live send —
 * including when the pending assistant placeholder mounted in the same React
 * batch (`index === messageCount - 2`).
 */
export function isLiveTrailingUserMessage({
  role,
  index,
  messageCount,
  threadRunning,
  lastRole,
}: {
  readonly role: string;
  readonly index: number;
  readonly messageCount: number;
  readonly threadRunning: boolean;
  readonly lastRole?: string;
}): boolean {
  if (role !== "user" || !threadRunning || messageCount <= 0) return false;
  if (index === messageCount - 1) return true;
  return index === messageCount - 2 && lastRole === "assistant";
}

/**
 * Whether a live send should allocate a turn-top runway and glide the new user
 * bubble beneath the top header. Brand-new 1-turn chats (`userTurnIndex === 0`)
 * already start under `topInset` at scroll offset 0 and need no runway.
 */
export function isTurnAnchorEligible(userTurnIndex: number): boolean {
  return userTurnIndex > 0;
}

type TimestampLike = Date | string | number | null | undefined;

type UnreadAnchorMessage = {
  readonly id: string;
  readonly createdAt?: TimestampLike;
};

function timestampMs(value: TimestampLike): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Returns the earliest visible message newer than lastReadAt.
 * Null means there is no unread anchor in the currently loaded window.
 */
export function firstUnreadMessageId<TMessage extends UnreadAnchorMessage>({
  messages,
  lastReadAt,
  isHidden,
}: {
  readonly messages: readonly TMessage[];
  readonly lastReadAt: TimestampLike;
  readonly isHidden?: (message: TMessage) => boolean;
}): string | null {
  const readAtMs = timestampMs(lastReadAt);
  if (readAtMs == null) return null;
  for (const message of messages) {
    if (isHidden?.(message)) continue;
    const messageMs = timestampMs(message.createdAt);
    if (messageMs != null && messageMs > readAtMs) return message.id;
  }
  return null;
}
