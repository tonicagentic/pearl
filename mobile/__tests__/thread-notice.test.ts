import { classifyThreadNotice, silentCancelledTurn } from "../src/chat/thread-notice";

describe("classifyThreadNotice", () => {
  const base = {
    offline: false,
    connectionError: null,
    persistenceError: null,
    sendError: null,
    canResend: false,
    sendPreparing: false,
    pendingMessage: null,
    hasLocalSend: false,
    hasLoadedHistory: true,
    showReplyInterrupted: false,
    unifiedEveError: null,
  };

  it("routes save failures to the error chrome", () => {
    const notice = classifyThreadNotice({
      ...base,
      persistenceError: "Save failed",
      onRetrySave: () => {},
    });
    expect(notice).toMatchObject({
      kind: "error",
      title: "Could not save this chat.",
      detail: "It’s still on this phone.",
      actionLabel: "Retry",
    });
  });

  it("stays quiet when a stream drop is retrying in the background", () => {
    const notice = classifyThreadNotice({
      ...base,
      connectionError: "Lost the connection to Pearl.",
      showReplyInterrupted: true,
      onReconnect: () => {},
    });
    expect(notice).toBeNull();
  });

  it("keeps offline save failures visible", () => {
    const notice = classifyThreadNotice({
      ...base,
      offline: true,
      persistenceError: "Save failed",
    });
    expect(notice?.kind).toBe("error");
  });

  it("stays quiet when nothing failed", () => {
    expect(classifyThreadNotice(base)).toBeNull();
  });

  it("shows Token Pass capacity as an upgrade state instead of resend", () => {
    const onViewUpgrade = jest.fn();
    const notice = classifyThreadNotice({
      ...base,
      canResend: true,
      tokenPassCapacityText: "The shared free-model window is resting.",
      onViewUpgrade,
    });
    expect(notice).toMatchObject({
      kind: "error",
      title: "Free model capacity is temporarily unavailable.",
      actionLabel: "View upgrade",
    });
    if (notice?.kind === "error") notice.onRetry?.();
    expect(onViewUpgrade).toHaveBeenCalledTimes(1);
  });

  it("offers an editable review only after checking saved goals", () => {
    const onReview = jest.fn();
    const interrupted = { goals: true, draft: "Review goals", checking: false, onReview };
    expect(classifyThreadNotice({ ...base, interrupted: { ...interrupted, checking: true } })?.kind).toBe("status");
    const retryCheck = jest.fn();
    const failed = classifyThreadNotice({ ...base, interrupted: { ...interrupted, retryCheck } });
    if (failed?.kind === "error") failed.onRetry?.();
    expect(retryCheck).toHaveBeenCalledTimes(1);
    expect(classifyThreadNotice({ ...base, interrupted: { ...interrupted, draft: null } })?.kind).toBe("status");
    const notice = classifyThreadNotice({ ...base, interrupted });
    expect(notice).toMatchObject({ actionLabel: "Review goals" });
    expect(onReview).not.toHaveBeenCalled();
    if (notice?.kind === "error") notice.onRetry?.();
    expect(onReview).toHaveBeenCalledWith("Review goals");
  });

  it("offers draft review instead of resend when the original writer is gone", () => {
    const onReviewUnconfirmed = jest.fn();
    const notice = classifyThreadNotice({ ...base, canResend: true, hasLocalSend: true, onReviewUnconfirmed });
    expect(notice).toMatchObject({ actionLabel: "Review draft" });
    if (notice?.kind === "error") notice.onRetry?.();
    expect(onReviewUnconfirmed).toHaveBeenCalledTimes(1);
  });

  it("shows a committed empty reply without suggesting an unsafe resend", () => {
    const notice = classifyThreadNotice({
      ...base,
      emptyReply: true,
      hasLocalSend: true,
      onResend: () => {},
    });
    expect(notice).toEqual({
      kind: "error",
      title: "Pearl didn’t return a reply.",
      detail: "Check any actions it took before trying again, or ask a follow-up.",
    });
    expect(classifyThreadNotice({ ...base, emptyReply: true, replyVisible: true })).toBeNull();
    expect(classifyThreadNotice({ ...base, emptyReply: true, reconnecting: true })?.kind).toBe("connection");
  });

  it("shows the preparing banner while idle", () => {
    const notice = classifyThreadNotice({
      ...base,
      sendPreparing: true,
    });
    expect(notice).toEqual({
      kind: "status",
      text: "Still sending your last message…",
    });
  });

  it("hides the preparing banner once the reply is on screen", () => {
    expect(
      classifyThreadNotice({
        ...base,
        sendPreparing: true,
        replyVisible: true,
      }),
    ).toBeNull();
  });

  it("explains a cancelled turn that left no reply", () => {
    expect(
      classifyThreadNotice({ ...base, silentCancel: true }),
    ).toEqual({
      kind: "status",
      text: "Pearl stopped before it replied.",
    });
    expect(
      classifyThreadNotice({
        ...base,
        silentCancel: true,
        capReachedText: "You’ve reached your usage spend cap. $9.60 of $10.00 this period.",
      }),
    ).toEqual({
      kind: "status",
      text: "You’ve reached your usage spend cap. $9.60 of $10.00 this period.",
    });
    expect(
      classifyThreadNotice({ ...base, silentCancel: true, replyVisible: true }),
    ).toBeNull();
    expect(
      classifyThreadNotice({ ...base, silentCancel: true, sendBlocked: true }),
    ).toBeNull();
    expect(
      classifyThreadNotice({
        ...base,
        silentCancel: true,
        cancellation: {
          text: "You used this month’s $5 fair-use allowance. Subscribe to Pearl for higher limits and the full model catalog, or wait until next month.",
          retry: false,
        },
      }),
    ).toEqual({
      kind: "status",
      text: "You used this month’s $5 fair-use allowance. Subscribe to Pearl for higher limits and the full model catalog, or wait until next month.",
    });
    expect(
      classifyThreadNotice({
        ...base,
        silentCancel: true,
        canResend: true,
        onResend: () => {},
        cancellation: { text: "Pearl stopped before it replied. Nothing from this turn was published.", retry: true },
      }),
    ).toMatchObject({
      kind: "error",
      title: "Pearl stopped before it replied. Nothing from this turn was published.",
      actionLabel: "Retry",
    });
  });

  it("detects a cancelled turn with no assistant content", () => {
    expect(silentCancelledTurn({
      events: [{ type: "turn.settled", data: { turnId: "t1", outcome: "cancelled" } }],
      messages: [{ role: "user", parts: [{ type: "text" }], metadata: { turnId: "t1" } }],
    })).toBe(true);
    expect(silentCancelledTurn({
      events: [{ type: "turn.settled", data: { turnId: "t1", outcome: "cancelled" } }],
      messages: [{ role: "assistant", parts: [{ type: "text" }], metadata: { turnId: "t1" } }],
    })).toBe(false);
    expect(silentCancelledTurn({
      events: [{ type: "turn.settled", data: { turnId: "t1", outcome: "completed" } }],
      messages: [],
    })).toBe(false);
    expect(silentCancelledTurn({
      events: [
        { type: "turn.settled", data: { turnId: "t1", outcome: "cancelled" } },
        { type: "delivery.settled", data: { outcome: "ignored" } },
      ],
      messages: [{ role: "user", parts: [{ type: "text" }], metadata: { turnId: "t1" } }],
    })).toBe(true);
    expect(silentCancelledTurn({
      events: [
        { type: "turn.settled", data: { turnId: "t1", outcome: "cancelled" } },
        { type: "turn.started", data: { turnId: "t2" } },
      ],
      messages: [{ role: "user", parts: [{ type: "text" }] }],
    })).toBe(false);
  });

  it("keeps Resend ahead of a preparing send", () => {
    const notice = classifyThreadNotice({
      ...base,
      canResend: true,
      sendPreparing: true,
      replyVisible: true,
      onResend: () => {},
    });
    expect(notice).toMatchObject({
      kind: "error",
      title: "Couldn’t confirm delivery.",
      actionLabel: "Resend",
    });
  });
});
