export type ThreadConnectionNotice = {
  readonly kind: "connection";
  readonly phase: "dropped" | "reconnecting" | "resumed";
  readonly message?: string;
  readonly attempt?: number;
  readonly onRetry?: () => void;
  readonly onResumedClear?: () => void;
};

export type ThreadErrorNotice = {
  readonly kind: "error";
  readonly title: string;
  readonly detail: string;
  readonly retrying?: boolean;
  readonly actionLabel?: string;
  readonly onRetry?: () => void;
};

export type ThreadStatusNotice = {
  readonly kind: "status";
  readonly text: string;
};

export type ThreadFooterNotice =
  | ThreadConnectionNotice
  | ThreadErrorNotice
  | ThreadStatusNotice;

export function silentCancelledTurn(input: {
  readonly events: readonly {
    readonly type?: string;
    readonly data?: unknown;
  }[];
  readonly messages: readonly {
    readonly role: string;
    readonly parts: readonly unknown[];
    readonly metadata?: { readonly turnId?: string };
  }[];
}): boolean {
  // A cancel settles the turn, then settles the delivery. The last event is
  // often `delivery.settled`, so walk back to the turn that just closed.
  let settled: { readonly outcome?: unknown; readonly turnId?: unknown } | null =
    null;
  for (let index = input.events.length - 1; index >= 0; index -= 1) {
    const event = input.events[index];
    if (event?.type === "turn.started") return false;
    if (event?.type !== "turn.settled") continue;
    const data = event.data;
    settled =
      data && typeof data === "object"
        ? (data as { readonly outcome?: unknown; readonly turnId?: unknown })
        : null;
    break;
  }
  if (settled?.outcome !== "cancelled" || typeof settled.turnId !== "string") {
    return false;
  }
  const turnId = settled.turnId;
  return !input.messages.some(
    (message) =>
      message.role === "assistant" &&
      message.metadata?.turnId === turnId &&
      message.parts.length > 0,
  );
}

export type ClassifyThreadNoticeInput = {
  readonly offline: boolean;
  readonly connectionError: string | null;
  readonly persistenceError: string | null;
  readonly sendError: string | null;
  readonly canResend: boolean;
  readonly sendPreparing: boolean;
  /** Thinking / running reply already on screen — hush the preparing banner. */
  readonly replyVisible?: boolean;
  readonly pendingMessage: string | null;
  readonly hasLocalSend: boolean;
  readonly hasLoadedHistory: boolean;
  readonly showReplyInterrupted: boolean;
  readonly unifiedEveError: string | null;
  readonly reconnecting?: boolean;
  readonly reconnectAttempt?: number;
  readonly saveRetrying?: boolean;
  readonly onReconnect?: () => void;
  readonly onRetrySave?: () => void;
  readonly onResend?: () => void;
  readonly onReviewUnconfirmed?: () => void;
  readonly onReviewPending?: (text: string) => void;
  readonly interrupted?: {
    readonly goals: boolean;
    readonly draft: string | null;
    readonly checking: boolean;
    readonly retryCheck?: () => void;
    readonly onReview: (draft: string) => void;
  };
  /** Access is already explained next to the composer. Keep draft/save recovery. */
  readonly sendBlocked?: boolean;
  readonly onClearResumed?: () => void;
  /**
   * The latest turn settled cancelled and left no assistant content.
   * Billing owns that explanation when `sendBlocked` is set.
   */
  readonly silentCancel?: boolean;
  readonly cancellation?: { readonly text: string; readonly retry: boolean } | null;
  /**
   * Client-side period check. Used when the server still reports the account
   * as allowed, so the credit-pack card is not on screen.
   */
  readonly capReachedText?: string | null;
};

/**
 * Map chat failure surfaces onto connection / error / status footers.
 * Connection and save never share the same chrome.
 */
export function classifyThreadNotice(
  input: ClassifyThreadNoticeInput,
): ThreadFooterNotice | null {
  const { pendingMessage, onReviewPending } = input;
  const reviewPending = input.onReviewUnconfirmed ??
    (pendingMessage && !input.hasLocalSend && onReviewPending ? () => onReviewPending(pendingMessage) : undefined);
  if (reviewPending) {
    return {
      kind: "error",
      title: "Delivery wasn’t confirmed.",
      detail: "Review the message before sending it again.",
      actionLabel: "Review draft",
      onRetry: reviewPending,
    };
  }
  if (input.sendBlocked && !input.persistenceError) return null;
  if (input.offline) {
    if (input.persistenceError) {
      return {
        kind: "error",
        title: "Could not save this chat.",
        detail: "It’s still on this phone.",
        retrying: false,
      };
    }
    if (input.canResend || input.pendingMessage) {
      return {
        kind: "error",
        title: "Couldn’t confirm delivery.",
        detail: "Open this chat again when you’re online.",
      };
    }
    return {
      kind: "connection",
      phase: "dropped",
      message: "You’re offline.",
    };
  }

  if (input.reconnecting) {
    return {
      kind: "connection",
      phase: "reconnecting",
      attempt: input.reconnectAttempt,
    };
  }

  // Stream drops retry in the background. Offline is handled above.

  if (input.persistenceError) {
    return {
      kind: "error",
      title: "Could not save this chat.",
      detail: "It’s still on this phone.",
      retrying: Boolean(input.saveRetrying),
      actionLabel: "Retry",
      onRetry: input.onRetrySave,
    };
  }

  if (input.silentCancel && !input.replyVisible) {
    const text = input.capReachedText?.trim()
      || input.cancellation?.text
      || "Pearl stopped before it replied.";
    if (input.cancellation?.retry && !input.capReachedText) {
      return {
        kind: "error",
        title: text,
        detail: "Send the same message again. This does not repeat a publish.",
        actionLabel: input.onResend ? "Retry" : undefined,
        onRetry: input.onResend,
      };
    }
    return { kind: "status", text };
  }

  if (input.canResend) {
    return {
      kind: "error",
      title: "Couldn’t confirm delivery.",
      detail: "Your message is still here.",
      actionLabel: "Resend",
      onRetry: input.onResend,
    };
  }

  if (input.sendPreparing && !input.replyVisible) {
    return { kind: "status", text: "Still sending your last message…" };
  }

  const review = input.interrupted;
  if (review && !input.replyVisible && !input.hasLocalSend && !input.pendingMessage && !input.sendError) {
    if (review.checking) return { kind: "status", text: "Checking which goals are already saved…" };
    if (review.retryCheck) return {
      kind: "error", title: "Couldn’t check your saved goals.",
      detail: "Try again before reviewing the remaining goals.",
      actionLabel: "Retry", onRetry: review.retryCheck,
    };
    const draft = review.draft;
    if (!draft) return { kind: "status", text: "All the proposed goal titles are already on your list." };
    return {
      kind: "error",
      title: "Your request was interrupted.",
      detail: review.goals
        ? "Review the remaining goals before asking Pearl to save them."
        : "Review a draft to pick up where you left off.",
      actionLabel: review.goals ? "Review goals" : "Review draft",
      onRetry: () => review.onReview(draft),
    };
  }

  if (input.sendError) {
    if (/didn'?t return a reply/i.test(input.sendError)) {
      return {
        kind: "error",
        title: "Pearl didn’t return a reply.",
        detail: "Send it again.",
        actionLabel: input.hasLocalSend ? "Retry" : undefined,
        onRetry: input.hasLocalSend ? input.onResend : undefined,
      };
    }
    return {
      kind: "error",
      title: "Couldn’t reach Pearl.",
      detail: input.sendError,
      actionLabel: input.hasLocalSend ? "Resend" : undefined,
      onRetry: input.hasLocalSend ? input.onResend : undefined,
    };
  }

  if (input.unifiedEveError && !input.pendingMessage) {
    return { kind: "status", text: input.unifiedEveError };
  }

  if (input.pendingMessage && !input.hasLocalSend && !input.hasLoadedHistory) {
    return {
      kind: "error",
      title: "Couldn’t confirm delivery.",
      detail: "Open this chat again when you’re online.",
    };
  }

  return null;
}
