import {
  __resetLiveReplyTextForTests,
  __setLiveReplyPublishSchedulerForTests,
  absorbContentDelta,
  clearLiveReplyText,
  flushLiveReplyPublish,
  getLiveReplyParts,
  getLiveReplyTurnId,
  pushLiveReplyDelta,
  reconcileLiveReplyWithSnapshot,
  seedLiveReplyParts,
  subscribeLiveReplyText,
} from "../src/live-reply-text";
import { applyLiveReplyOverlay } from "../src/apply-live-reply";

const sessionA = { id: "a" };
const sessionB = { id: "b" };

beforeEach(() => {
  __resetLiveReplyTextForTests();
});

describe("pushLiveReplyDelta", () => {
  it("treats omitted kind as text", () => {
    pushLiveReplyDelta(sessionA, { partId: "p1", delta: "Hello" });
    expect(getLiveReplyParts(sessionA)).toEqual([
      { id: "p1", text: "Hello", turnId: null },
    ]);
  });

  it("rejects explicit non-text kinds", () => {
    pushLiveReplyDelta(sessionA, {
      partId: "r1",
      kind: "reasoning",
      delta: "secret",
    });
    expect(getLiveReplyParts(sessionA)).toEqual([]);
  });

  it("records an ignored reasoning announce so omitted-kind tails stay out of the reply", () => {
    // Persisted stream: kind is set on the first chunk only, and that chunk
    // is routed ignore before the buffer used to see it.
    absorbContentDelta(sessionA, "ignore", {
      partId: "run_0.0",
      kind: "reasoning",
      delta: '"',
    });
    absorbContentDelta(sessionA, "push", {
      partId: "run_0.0",
      delta: "Is Breckenridge open — likely a place.",
    });
    absorbContentDelta(sessionA, "push", {
      partId: "run_0.1",
      kind: "text",
      delta: "Which",
    });
    expect(getLiveReplyParts(sessionA)).toEqual([
      { id: "run_0.1", text: "Which", turnId: null },
    ]);
  });

  it("does not hold omitted reasoning tails after the announce was recorded", () => {
    absorbContentDelta(sessionA, "ignore", {
      partId: "run_0.0",
      kind: "reasoning",
      delta: "User",
    });
    expect(
      absorbContentDelta(sessionA, "hold", {
        partId: "run_0.0",
        delta: " wants a goal",
      }),
    ).toBe("drop");
    expect(
      absorbContentDelta(sessionA, "hold", {
        partId: "run_0.1",
        kind: "text",
        delta: "What",
      }),
    ).toBe("hold");
  });

  it("keeps rejecting omitted-kind follow-ups after a reasoning announce", () => {
    // eve tags kind on the first chunk only; tails must not leak into text.
    pushLiveReplyDelta(sessionA, {
      partId: "r1",
      kind: "reasoning",
      delta: "User ",
    });
    pushLiveReplyDelta(sessionA, {
      partId: "r1",
      delta: "wants to set a new goal. Need to ask via ask_question…",
    });
    expect(getLiveReplyParts(sessionA)).toEqual([]);
  });

  it("still treats a first omitted-kind delta as text", () => {
    pushLiveReplyDelta(sessionA, {
      partId: "p1",
      delta: "I'll help with that.",
    });
    expect(getLiveReplyParts(sessionA)).toEqual([
      { id: "p1", text: "I'll help with that.", turnId: null },
    ]);
  });

  it("clears non-text memory when the turnId changes", () => {
    pushLiveReplyDelta(sessionA, {
      turnId: "t1",
      partId: "r1",
      kind: "reasoning",
      delta: "plan",
    });
    pushLiveReplyDelta(sessionA, {
      turnId: "t2",
      partId: "r1",
      delta: "fresh text part id reuse",
    });
    expect(getLiveReplyParts(sessionA)).toEqual([
      { id: "r1", text: "fresh text part id reuse", turnId: "t2" },
    ]);
  });

  it("accumulates deltas on the same part", () => {
    pushLiveReplyDelta(sessionA, { partId: "p1", kind: "text", delta: "Hel" });
    pushLiveReplyDelta(sessionA, { partId: "p1", delta: "lo" });
    expect(getLiveReplyParts(sessionA)).toEqual([
      { id: "p1", text: "Hello", turnId: null },
    ]);
  });

  it("keeps concurrent sessions isolated with the same partId", () => {
    pushLiveReplyDelta(sessionA, {
      turnId: "tA",
      partId: "p1",
      delta: "Alpha",
    });
    pushLiveReplyDelta(sessionB, {
      turnId: "tB",
      partId: "p1",
      delta: "Beta",
    });
    pushLiveReplyDelta(sessionA, { turnId: "tA", partId: "p1", delta: "!" });
    expect(getLiveReplyParts(sessionA)).toEqual([
      { id: "p1", text: "Alpha!", turnId: "tA" },
    ]);
    expect(getLiveReplyParts(sessionB)).toEqual([
      { id: "p1", text: "Beta", turnId: "tB" },
    ]);
  });

  it("drops prior parts when the turnId changes on the same session", () => {
    pushLiveReplyDelta(sessionA, {
      turnId: "t1",
      partId: "p1",
      delta: "old",
    });
    pushLiveReplyDelta(sessionA, {
      turnId: "t2",
      partId: "p2",
      delta: "new",
    });
    expect(getLiveReplyParts(sessionA)).toEqual([
      { id: "p2", text: "new", turnId: "t2" },
    ]);
    expect(getLiveReplyTurnId(sessionA)).toBe("t2");
  });
});

describe("seedLiveReplyParts", () => {
  it("seeds a held catch-up reply in one shot", () => {
    seedLiveReplyParts(sessionA, {
      turnId: "t1",
      parts: [{ id: "p1", text: "Hello world" }],
    });
    expect(getLiveReplyParts(sessionA)).toEqual([
      { id: "p1", text: "Hello world", turnId: "t1" },
    ]);
  });

  it("replaces any prior buffer so catch-up does not append twice", () => {
    pushLiveReplyDelta(sessionA, { partId: "p1", delta: "stale" });
    seedLiveReplyParts(sessionA, {
      parts: [{ id: "p1", text: "fresh reply" }],
    });
    expect(getLiveReplyParts(sessionA)).toEqual([
      { id: "p1", text: "fresh reply", turnId: null },
    ]);
  });

  it("keeps rejecting reasoning tails after a same-turn catch-up seed", () => {
    pushLiveReplyDelta(sessionA, {
      turnId: "t1",
      partId: "run_0.0",
      kind: "reasoning",
      delta: "plan",
    });
    seedLiveReplyParts(sessionA, {
      turnId: "t1",
      parts: [{ id: "run_0.1", text: "Answer" }],
    });
    pushLiveReplyDelta(sessionA, {
      turnId: "t1",
      partId: "run_0.0",
      delta: " more thought",
    });
    expect(getLiveReplyParts(sessionA)).toEqual([
      { id: "run_0.1", text: "Answer", turnId: "t1" },
    ]);
  });

  it("does not seed empty parts", () => {
    seedLiveReplyParts(sessionA, { parts: [] });
    expect(getLiveReplyParts(sessionA)).toEqual([]);
  });

  it("leaves another session untouched when seeding", () => {
    pushLiveReplyDelta(sessionB, { partId: "p1", delta: "keep" });
    seedLiveReplyParts(sessionA, {
      parts: [{ id: "p1", text: "seeded" }],
    });
    expect(getLiveReplyParts(sessionB)).toEqual([
      { id: "p1", text: "keep", turnId: null },
    ]);
  });
});

describe("reconcileLiveReplyWithSnapshot", () => {
  it("shows each short continuation immediately across multiple line commits", () => {
    const part = { id: "p1", type: "text", text: "Hello" };
    const push = (delta: string) => pushLiveReplyDelta(sessionA, { turnId: "t", partId: part.id, delta });
    push("Hello");
    pushLiveReplyDelta(sessionA, { turnId: "t", partId: "r", kind: "reasoning", delta: "hidden" });
    const snapshot = () => reconcileLiveReplyWithSnapshot(sessionA, [{ role: "assistant", parts: [part] }]);
    snapshot();
    pushLiveReplyDelta(sessionA, { turnId: "t", partId: "r", delta: "still hidden" });
    for (const delta of [" w", "or", "ld"]) {
      push(delta);
      const row = { role: "assistant", content: [{ ...part }] };
      const next = applyLiveReplyOverlay([row], getLiveReplyParts(sessionA));
      part.text += delta;
      expect(next[0]?.content).toEqual([{ ...part }]);
      snapshot();
    }
    clearLiveReplyText(sessionA);
    push("New");
    expect(getLiveReplyParts(sessionA)[0]?.text).toBe("New");
  });

  it("resumes from a longer committed snapshot after replaying only its suffix", () => {
    seedLiveReplyParts(sessionA, { turnId: "t", parts: [{ id: "p", text: "lo" }] });
    reconcileLiveReplyWithSnapshot(sessionA, [{
      role: "assistant", parts: [{ type: "text", id: "p", text: "Hello" }],
    }]);
    pushLiveReplyDelta(sessionA, { turnId: "t", partId: "p", delta: "!" });
    expect(getLiveReplyParts(sessionA)[0]?.text).toBe("Hello!");
    pushLiveReplyDelta(sessionA, { turnId: "new", partId: "p", delta: "Hi" });
    expect(getLiveReplyParts(sessionA)[0]?.text).toBe("Hi");
  });

  it("coalesces a burst and cancels scheduled work on structural flush or stop", () => {
    let frame: (() => void) | null = null;
    const schedule = jest.fn((fn: () => void) => {
      frame = fn;
      return () => { frame = null; };
    });
    __setLiveReplyPublishSchedulerForTests({ schedule });
    const listener = jest.fn();
    const unsubscribe = subscribeLiveReplyText(sessionA, listener);
    const push = () => pushLiveReplyDelta(sessionA, { partId: "p", delta: "a" });
    push(); push(); push();
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(listener).not.toHaveBeenCalled();
    frame!();
    expect(listener).toHaveBeenCalledTimes(1);
    push();
    flushLiveReplyPublish(sessionA);
    expect(frame).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    push();
    clearLiveReplyText(sessionA);
    expect(frame).toBeNull();
    expect(getLiveReplyParts(sessionA)).toEqual([]);
    unsubscribe();
  });

  it("keeps deltas ahead of the snapshot", () => {
    pushLiveReplyDelta(sessionA, { partId: "p1", delta: "Hello world" });
    reconcileLiveReplyWithSnapshot(sessionA, [
      {
        role: "assistant",
        parts: [{ id: "p1", type: "text", text: "Hello" }],
      },
    ]);
    expect(getLiveReplyParts(sessionA)).toEqual([
      { id: "p1", text: "Hello world", turnId: null },
    ]);
  });

  it("clears when the snapshot catches up", () => {
    pushLiveReplyDelta(sessionA, { partId: "p1", delta: "Hello" });
    reconcileLiveReplyWithSnapshot(sessionA, [
      {
        role: "assistant",
        parts: [{ id: "p1", type: "text", text: "Hello" }],
      },
    ]);
    expect(getLiveReplyParts(sessionA)).toEqual([]);
  });

  it("does not clear another session when this one catches up", () => {
    pushLiveReplyDelta(sessionA, { partId: "p1", delta: "Hello" });
    pushLiveReplyDelta(sessionB, { partId: "p1", delta: "Other" });
    reconcileLiveReplyWithSnapshot(sessionA, [
      {
        role: "assistant",
        parts: [{ id: "p1", type: "text", text: "Hello" }],
      },
    ]);
    expect(getLiveReplyParts(sessionA)).toEqual([]);
    expect(getLiveReplyParts(sessionB)).toEqual([
      { id: "p1", text: "Other", turnId: null },
    ]);
  });
});

describe("applyLiveReplyOverlay", () => {
  it("preserves untouched row and array identities when the snapshot already covers a delta", () => {
    const rows = [{ role: "assistant", content: [{ type: "text", id: "p", text: "Hello" }] }];
    expect(applyLiveReplyOverlay(rows, [{ id: "p", text: "Hello" }])).toBe(rows);
  });
  it("extends an assistant bubble with ahead-of-line text", () => {
    pushLiveReplyDelta(sessionA, { partId: "p1", delta: "Hello world" });
    const next = applyLiveReplyOverlay(
      [
        {
          role: "assistant",
          content: [{ type: "text", id: "p1", text: "Hello" }],
        },
      ],
      getLiveReplyParts(sessionA),
    );
    expect(next[0]?.content).toEqual([
      { type: "text", id: "p1", text: "Hello world" },
    ]);
  });

  it("does not paint another session's parts into this thread", () => {
    pushLiveReplyDelta(sessionA, { partId: "p1", delta: "Alpha" });
    pushLiveReplyDelta(sessionB, { partId: "p2", delta: "Beta" });
    const next = applyLiveReplyOverlay(
      [
        {
          role: "assistant",
          content: [{ type: "text", id: "p1", text: "A" }],
        },
      ],
      getLiveReplyParts(sessionA),
    );
    const texts = (next[0]?.content as { text?: string }[]).map(
      (part) => part.text,
    );
    expect(texts.join("")).toContain("Alpha");
    expect(texts.join("")).not.toContain("Beta");
  });

  it("does not splice a mismatched turnId into an existing assistant row", () => {
    const next = applyLiveReplyOverlay(
      [
        {
          role: "assistant",
          content: [{ type: "text", id: "p1", text: "Hello" }],
          metadata: { custom: { turnId: "turn_a" } },
        },
      ],
      [{ id: "p2", text: "Intruder", turnId: "turn_b" }],
    );
    expect(next[0]?.content).toEqual([
      { type: "text", id: "p1", text: "Hello" },
    ]);
  });

  afterEach(() => {
    clearLiveReplyText(sessionA);
    clearLiveReplyText(sessionB);
  });
});
