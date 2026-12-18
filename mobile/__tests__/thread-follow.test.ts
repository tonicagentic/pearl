import {
  createThreadFollow,
  firstUnreadMessageId,
  followEndOffset,
  isLiveTrailingUserMessage,
  isTurnAnchorEligible,
  turnRunwayHeight,
} from "../src/chat/thread-follow";

describe("explicit stream follow", () => {
  const turn = { conversationId: "c1", userId: "u1", turnId: "t1" };
  const size = (contentHeight: number, viewportHeight = 700) => ({
    contentHeight,
    viewportHeight,
  });

  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  it("leaves the initial reading position alone until tapped, even after growth", () => {
    const scroll = jest.fn();
    const follow = createThreadFollow(scroll);
    follow.setTurn(turn);
    follow.resize(size(700));
    follow.resize(size(750));
    jest.runAllTimers();
    expect(scroll).not.toHaveBeenCalled();
    expect(follow.isFollowing()).toBe(false);

    // This is less overflow than the header inset, but the last line would
    // otherwise be hidden by the dock.
    follow.jump(size(750), true);
    expect(scroll).toHaveBeenCalledWith({ offset: 50, animated: false });
    expect(follow.isFollowing()).toBe(true);
  });

  it("coalesces line wraps, composer padding and keyboard resize to the latest end", () => {
    const scroll = jest.fn();
    const follow = createThreadFollow(scroll);
    follow.setTurn(turn);
    follow.jump(size(1000), true);
    scroll.mockClear();
    follow.resize(size(1000));
    follow.resize(size(1000.4));
    expect(jest.getTimerCount()).toBe(0);
    follow.resize(size(1022));
    follow.resize(size(1044));
    follow.resize(size(1044, 400));
    follow.resize(size(1070, 400));
    expect(scroll).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(1);
    jest.runAllTimers();
    expect(scroll.mock.calls).toEqual([[{ offset: 670, animated: false }]]);

    follow.resize(size(1070, 700));
    jest.runAllTimers();
    expect(scroll).toHaveBeenLastCalledWith({ offset: 370, animated: false });
    follow.resize(size(1090, 700));
    follow.resize(size(1070, 700));
    jest.runAllTimers();
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it("cancels queued work on drag, stays detached through growth, and lets a tap rejoin", () => {
    const scroll = jest.fn();
    const follow = createThreadFollow(scroll);
    follow.setTurn(turn);
    follow.jump(size(1000), false);
    follow.resize(size(1024));
    follow.detach();
    follow.resize(size(1300));
    jest.runAllTimers();
    expect(scroll).toHaveBeenCalledTimes(1);
    follow.jump(size(1300), false);
    follow.resize(size(1324));
    jest.runAllTimers();
    expect(scroll).toHaveBeenLastCalledWith({ offset: 624, animated: false });
  });

  it.each([
    { ...turn, conversationId: "c2" },
    { ...turn, userId: "u2" },
    { ...turn, turnId: "t2" },
    null,
  ])("resets on switch or settlement: %j", (next) => {
    const scroll = jest.fn();
    const follow = createThreadFollow(scroll);
    follow.setTurn(turn);
    follow.jump(size(1000), true);
    follow.resize(size(1200));
    follow.setTurn(next);
    follow.resize(size(1400));
    jest.runAllTimers();
    expect(follow.isFollowing()).toBe(false);
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("keeps following when an optimistic turn receives its IDs", () => {
    const scroll = jest.fn();
    const follow = createThreadFollow(scroll);
    follow.setTurn({ ...turn, conversationId: null, turnId: null });
    follow.jump(size(1000), true);
    follow.setTurn(turn);
    follow.resize(size(1100));
    jest.runAllTimers();
    expect(scroll).toHaveBeenLastCalledWith({ offset: 400, animated: false });
  });

  it.each([true, false])("keeps settled jumps one-shot with motion=%s", (motion) => {
    const scroll = jest.fn();
    const follow = createThreadFollow(scroll);
    follow.jump(size(1000), motion);
    follow.resize(size(1100));
    follow.setTurn(turn);
    follow.resize(size(1200));
    jest.runAllTimers();
    expect(scroll.mock.calls).toEqual([[{ offset: 300, animated: motion }]]);
  });
});

describe("followEndOffset", () => {
  it("keeps a short keyboard-open tail under the header", () => {
    // content = top inset + bubble + composer pad; still shorter than the
    // viewport below the glass bar, so scrolling to the end would pull the
    // bubble into the header.
    expect(
      followEndOffset({
        contentHeight: 800,
        viewportHeight: 700,
        topInset: 110,
      }),
    ).toBe(0);
  });

  it("pins a long thread to the end", () => {
    expect(
      followEndOffset({
        contentHeight: 2000,
        viewportHeight: 700,
        topInset: 110,
      }),
    ).toBe(1300);
  });

  it("returns 0 when the viewport is not measured yet", () => {
    expect(
      followEndOffset({
        contentHeight: 2000,
        viewportHeight: 0,
        topInset: 110,
      }),
    ).toBe(0);
  });
});

describe("turnRunwayHeight", () => {
  it("reserves open runway below a short newly anchored turn", () => {
    expect(
      turnRunwayHeight({
        viewportHeight: 800,
        topInset: 110,
        bottomInset: 130,
        activeTurnHeight: 72,
        turnGap: 12,
      }),
    ).toBe(476);
  });

  it("shrinks pixel-for-pixel as the assistant reply grows and clamps at 0", () => {
    const start = turnRunwayHeight({
      viewportHeight: 800,
      topInset: 110,
      bottomInset: 130,
      activeTurnHeight: 80,
      turnGap: 12,
    });
    const mid = turnRunwayHeight({
      viewportHeight: 800,
      topInset: 110,
      bottomInset: 130,
      activeTurnHeight: 280,
      turnGap: 12,
    });
    const overflow = turnRunwayHeight({
      viewportHeight: 800,
      topInset: 110,
      bottomInset: 130,
      activeTurnHeight: 700,
      turnGap: 12,
    });
    expect(start - mid).toBe(200);
    expect(overflow).toBe(0);
  });

  it("returns 0 before the viewport is measured", () => {
    expect(
      turnRunwayHeight({
        viewportHeight: 0,
        topInset: 110,
        bottomInset: 130,
        activeTurnHeight: 60,
      }),
    ).toBe(0);
  });
});

describe("isLiveTrailingUserMessage", () => {
  it("matches the trailing user bubble when pending assistant mounted in same batch", () => {
    expect(
      isLiveTrailingUserMessage({
        role: "user",
        index: 4,
        messageCount: 6,
        threadRunning: true,
        lastRole: "assistant",
      }),
    ).toBe(true);
  });

  it("matches when the user bubble is the very last row", () => {
    expect(
      isLiveTrailingUserMessage({
        role: "user",
        index: 0,
        messageCount: 1,
        threadRunning: true,
        lastRole: "user",
      }),
    ).toBe(true);
  });

  it("rejects historical user bubbles and settled threads", () => {
    expect(
      isLiveTrailingUserMessage({
        role: "user",
        index: 2,
        messageCount: 6,
        threadRunning: true,
        lastRole: "assistant",
      }),
    ).toBe(false);
    expect(
      isLiveTrailingUserMessage({
        role: "user",
        index: 4,
        messageCount: 6,
        threadRunning: false,
        lastRole: "assistant",
      }),
    ).toBe(false);
  });
});

describe("isTurnAnchorEligible", () => {
  it("skips anchoring on a brand-new first turn and enables it for follow-ups", () => {
    expect(isTurnAnchorEligible(0)).toBe(false);
    expect(isTurnAnchorEligible(2)).toBe(true);
  });
});

describe("firstUnreadMessageId", () => {
  it("returns the earliest message after lastReadAt", () => {
    const messages = [
      { id: "m1", createdAt: new Date("2026-01-01T10:00:00.000Z") },
      { id: "m2", createdAt: new Date("2026-01-01T11:00:00.000Z") },
      { id: "m3", createdAt: new Date("2026-01-01T12:00:00.000Z") },
    ];
    expect(firstUnreadMessageId({
      messages,
      lastReadAt: "2026-01-01T10:30:00.000Z",
    })).toBe("m2");
  });

  it("skips hidden messages when requested", () => {
    const messages = [
      { id: "h1", createdAt: new Date("2026-01-01T11:00:00.000Z"), hidden: true },
      { id: "m2", createdAt: new Date("2026-01-01T12:00:00.000Z"), hidden: false },
    ];
    expect(firstUnreadMessageId({
      messages,
      lastReadAt: "2026-01-01T10:30:00.000Z",
      isHidden: (message) => message.hidden,
    })).toBe("m2");
  });

  it("returns null for missing or invalid read markers", () => {
    const messages = [{ id: "m1", createdAt: new Date("2026-01-01T11:00:00.000Z") }];
    expect(firstUnreadMessageId({ messages, lastReadAt: null })).toBeNull();
    expect(firstUnreadMessageId({ messages, lastReadAt: "not-a-date" })).toBeNull();
  });
});
