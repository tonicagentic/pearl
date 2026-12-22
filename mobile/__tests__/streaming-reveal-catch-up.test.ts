import { renderHook } from "@testing-library/react-native";
import {
  __resetStreamingRevealForTests,
  advanceStreamingReveal,
  advanceStreamFades,
  snapStreamingReveal,
  tokenize,
  useStreamFades,
} from "../../lib/streaming-text-reveal";

// Match Metro's React alias for hooks imported from the shared web tree.
jest.mock(require.resolve("react", { paths: [__dirname + "/../../lib"] }), () =>
  jest.requireActual("react"));

beforeEach(() => {
  __resetStreamingRevealForTests();
});

describe("native streaming arrivals", () => {
  it("overlaps small groups without restarting a split word", () => {
    const previous = advanceStreamFades(undefined, "Hello", 0);
    const start = advanceStreamFades(previous, "Hello th", 70);
    const next = advanceStreamFades(start, "Hello there my friend", 140);
    expect(next.ranges).toEqual([
      { start: 6, end: 12, startedAt: 70 },
      { start: 12, end: 21, startedAt: 140 },
    ]);
    expect(advanceStreamFades(next, "Hallo world", 150).ranges).toEqual([]);
  });

  it("snaps on mount, catch-up, reduced motion and remount without replaying a tip", async () => {
    const renderTip = (text: string) => renderHook(
      ({ value, motion }) => useStreamFades(value, "part", motion),
      { initialProps: { value: text, motion: true } },
    );
    const first = await renderTip("Hello there");
    expect(first.result.current).toEqual([]);
    await first.rerender({ value: "Hello there friend", motion: true });
    expect(first.result.current[0]?.start).toBe(12);
    snapStreamingReveal();
    await first.rerender({ value: "Hello there friend again", motion: true });
    expect(first.result.current).toEqual([]);
    await first.rerender({ value: "Hello there friend again now", motion: false });
    expect(first.result.current).toEqual([]);
    await first.unmount();
    const second = await renderTip("Hello there friend again now here");
    expect(second.result.current).toEqual([]);
  });
});

describe("snapStreamingReveal", () => {
  it("shows the buffered catch-up text immediately with no fade", () => {
    snapStreamingReveal();
    const tokens = tokenize("one two three four five six");
    const progress = advanceStreamingReveal(tokens, 20, 1_000);
    expect(progress.shown).toBe(6);
    expect(progress.fadeFromWord).toBe(6);
  });

  it("shows the next single word immediately with tip fade after snap", () => {
    snapStreamingReveal();
    const backlog = tokenize("one two three four five six");
    const first = advanceStreamingReveal(backlog, 20, 1_000);
    expect(first.shown).toBe(6);
    expect(first.fadeFromWord).toBe(6);

    const grown = tokenize("one two three four five six seven");
    const next = advanceStreamingReveal(grown, 20, 1_010);
    expect(next.shown).toBe(7);
    expect(next.fadeFromWord).toBe(6);
  });

  it("shows a small live coalesced burst (2-12 words) with rolling fade", () => {
    snapStreamingReveal();
    const backlog = tokenize("one two three");
    const first = advanceStreamingReveal(backlog, 20, 1_000);
    expect(first.fadeFromWord).toBe(3);

    const grown = tokenize("one two three four five six seven");
    const next = advanceStreamingReveal(grown, 20, 1_016);
    expect(next.shown).toBe(7);
    expect(next.fadeFromWord).toBe(3);
  });

  it("shows a 120-token burst immediately with no tip fade", () => {
    const words = Array.from({ length: 120 }, (_, i) => `w${i}`).join(" ");
    const tokens = tokenize(words);
    const progress = advanceStreamingReveal(tokens, 20, 1_000);
    expect(progress.shown).toBe(120);
    expect(progress.fadeFromWord).toBe(120);
  });

  it("keeps concurrent keyed reveals isolated", () => {
    snapStreamingReveal("a");
    const a = advanceStreamingReveal(tokenize("one two three"), 20, 1_000, "a");
    expect(a.shown).toBe(3);

    snapStreamingReveal("b");
    const b = advanceStreamingReveal(
      tokenize("alpha beta gamma delta"),
      20,
      1_000,
      "b",
    );
    expect(b.shown).toBe(4);

    snapStreamingReveal("a");
    const bAfter = advanceStreamingReveal(
      tokenize("alpha beta gamma delta"),
      20,
      1_050,
      "b",
    );
    expect(bAfter.shown).toBe(4);
  });
});
