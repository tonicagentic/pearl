import {
  TASK_PAGE_SIZE,
  elapsedMsForRun,
  formatElapsed,
  stabilizeSubagentRuns,
} from "../../lib/chat/task-elapsed";

function run(overrides: Record<string, unknown> = {}) {
  return {
    callId: "call-1",
    name: "editor",
    at: 1_000,
    state: "running",
    delivered: true,
    ...overrides,
  };
}

describe("task-elapsed shared helpers", () => {
  test("TASK_PAGE_SIZE is the paging size used by TaskGroup", () => {
    expect(TASK_PAGE_SIZE).toBe(4);
  });

  test("formatElapsed buckets durations", () => {
    expect(formatElapsed(0)).toBe("<1s");
    expect(formatElapsed(999)).toBe("<1s");
    expect(formatElapsed(1000)).toBe("1.0s");
    expect(formatElapsed(9999)).toBe("9.9s");
    expect(formatElapsed(10000)).toBe("10s");
    expect(formatElapsed(59999)).toBe("59s");
    expect(formatElapsed(60000)).toBe("1m 0s");
    expect(formatElapsed(72500)).toBe("1m 12s");
  });

  test("elapsedMsForRun returns undefined without a start", () => {
    expect(elapsedMsForRun({ startedAt: undefined, now: 5, live: true })).toBe(
      undefined,
    );
  });

  test("elapsedMsForRun ticks while live", () => {
    expect(
      elapsedMsForRun({ startedAt: 1_000, now: 3_000, live: true }),
    ).toBe(2_000);
  });

  test("elapsedMsForRun freezes once settled", () => {
    expect(
      elapsedMsForRun({
        startedAt: 1_000,
        settledAt: 5_000,
        now: 9_000,
        live: false,
      }),
    ).toBe(4_000);
  });

  test("elapsedMsForRun returns undefined when not live and not settled", () => {
    expect(
      elapsedMsForRun({ startedAt: 1_000, now: 3_000, live: false }),
    ).toBe(undefined);
  });

  test("elapsedMsForRun clamps negative spans to zero", () => {
    expect(
      elapsedMsForRun({ startedAt: 5_000, settledAt: 1_000, now: 9_000, live: false }),
    ).toBe(0);
  });

  test("stabilizeSubagentRuns keeps identity when nothing changed", () => {
    const next = [run()];
    expect(stabilizeSubagentRuns(undefined, next)).toBe(next);
    expect(stabilizeSubagentRuns(next, next)).toBe(next);
  });

  test("stabilizeSubagentRuns returns a new array when a field changes", () => {
    const next = [run()];
    const changed = [run({ state: "done" })];
    expect(stabilizeSubagentRuns(next, changed)).not.toBe(next);
    expect(stabilizeSubagentRuns(next, changed)[0]).toBe(changed[0]);
  });

  test("stabilizeSubagentRuns returns next when lengths differ", () => {
    expect(stabilizeSubagentRuns([run()], [run(), run({ callId: "call-2" })])).toHaveLength(
      2,
    );
  });
});
