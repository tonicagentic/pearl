import {
  followEndOffset,
  isLiveTrailingUserMessage,
  isTurnAnchorEligible,
  turnRunwayHeight,
} from "../src/chat/thread-follow";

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
