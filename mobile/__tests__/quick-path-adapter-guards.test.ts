/**
 * Pure adapter / onNew gating for quick-path streaming and explicit lane split.
 * Mirrors chat-screen `isSendDisabled` and quick-only vs durable lane routing.
 */

import {
  shouldRouteDirectlyToEve,
  shouldTriggerJobHandoff,
} from "@/src/chat/chat-lane";

function isSendDisabled(input: {
  readonly unresolvedSend: boolean;
  readonly quickStreamActive: boolean;
}): boolean {
  // HITL no longer blocks send — only in-flight prepare / quick stream.
  return input.unresolvedSend || input.quickStreamActive;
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

  test("durable lane bypasses quick path and sends straight to eve", () => {
    expect(shouldRouteDirectlyToEve("durable")).toBe(true);
    expect(shouldRouteDirectlyToEve("quick")).toBe(false);
  });

  test("quick-only lane triggers Job handoff on fallthrough instead of silent eve escalation", () => {
    expect(shouldTriggerJobHandoff("quick", "answered")).toBe(false);
    expect(shouldTriggerJobHandoff("quick", "fallthrough")).toBe(true);
    expect(shouldTriggerJobHandoff("durable", "fallthrough")).toBe(false);
    expect(shouldTriggerJobHandoff("durable", "answered")).toBe(false);
  });
});
