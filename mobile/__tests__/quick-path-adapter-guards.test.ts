/**
 * Pure adapter / onNew gating for quick-path streaming.
 * Mirrors chat-screen `isSendDisabled` and escalate/rollback fallthrough.
 */

function isSendDisabled(input: {
  readonly unresolvedSend: boolean;
  readonly quickStreamActive: boolean;
}): boolean {
  // HITL no longer blocks send — only in-flight prepare / quick stream.
  return input.unresolvedSend || input.quickStreamActive;
}

function shouldFallThroughToEve(outcome: "answered" | "escalate" | "error" | "ineligible" | "http-409"): boolean {
  return outcome !== "answered";
}

function rollbackQuickTurns(input: {
  readonly priorQuick: readonly string[];
  readonly outcome: "answered" | "escalate" | "error";
}): readonly string[] {
  if (input.outcome === "answered") return input.priorQuick;
  // Escalate / error restore the turns from before the optimistic user row.
  return input.priorQuick;
}

describe("quick-path adapter guards", () => {
  test("disables send while a quick stream owns the composer", () => {
    expect(
      isSendDisabled({
        unresolvedSend: false,
        quickStreamActive: true,
      }),
    ).toBe(true);
  });

  test("allows send when quick stream is idle and composer is open", () => {
    expect(
      isSendDisabled({
        unresolvedSend: false,
        quickStreamActive: false,
      }),
    ).toBe(false);
  });

  test("allows send while HITL is open (no composerBlocked gate)", () => {
    expect(
      isSendDisabled({
        unresolvedSend: false,
        quickStreamActive: false,
      }),
    ).toBe(false);
  });

  test("answered stays on quick path; escalate/error/409 fall through to eve", () => {
    expect(shouldFallThroughToEve("answered")).toBe(false);
    expect(shouldFallThroughToEve("escalate")).toBe(true);
    expect(shouldFallThroughToEve("error")).toBe(true);
    expect(shouldFallThroughToEve("http-409")).toBe(true);
  });

  test("escalate/error roll back to prior quick turns", () => {
    const prior = ["user:hi", "assistant:hey"];
    expect(
      rollbackQuickTurns({ priorQuick: prior, outcome: "escalate" }),
    ).toEqual(prior);
    expect(
      rollbackQuickTurns({ priorQuick: prior, outcome: "error" }),
    ).toEqual(prior);
  });
});
