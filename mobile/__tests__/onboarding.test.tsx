import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { PropsWithChildren } from "react";

import {
  ONBOARDING_VERSION,
  pendingOnboardingState,
  type OnboardingState,
} from "@/lib/onboarding/catalog";
import {
  OnboardingProvider,
  useOnboarding,
} from "@/src/onboarding";
import {
  fetchOnboarding,
  saveOnboarding,
} from "@/src/onboarding-client";
import { activateOnboardingPrompt } from "@/src/onboarding-activation";
import { ACTIVATION_STEPS, activationStepFor } from "@/src/onboarding-motion";
import {
  getPearlTimelineFrameAt,
  PEARL_LAUNCH_HOLD_MS,
  PEARL_LAUNCH_REVEAL_MS,
  PEARL_LAUNCH_SYMBOL_SIZE,
  PEARL_MOTION_FRAME_MS,
  PEARL_MOTION_LOOP_MS,
  PEARL_MOTION_PATHS,
  PEARL_MOTION_SEQUENCE,
} from "@/src/pearl-motion";
import { shouldAnimateWelcomeHero } from "@/src/welcome-hero-motion";

jest.mock("@/src/onboarding-client", () => ({
  fetchOnboarding: jest.fn(),
  saveOnboarding: jest.fn(),
}));

const completed: OnboardingState = {
  version: ONBOARDING_VERSION,
  status: "completed",
  focusIds: ["planning"],
  currentStep: "done",
  tourCompleted: true,
  upgradeOutcome: "continued_free",
  completedAt: "2026-12-21T00:00:00.000Z",
  skippedAt: null,
  updatedAt: "2026-12-21T00:00:00.000Z",
};

function Wrapper({ children }: PropsWithChildren) {
  return (
    <OnboardingProvider enabled accountId="account-1">
      {children}
    </OnboardingProvider>
  );
}

beforeEach(() => {
  jest.mocked(fetchOnboarding).mockResolvedValue(pendingOnboardingState());
  jest.mocked(saveOnboarding).mockReset();
});

test("persists onboarding progress and keeps failures retryable", async () => {
  const { result } = await renderHook(() => useOnboarding(), {
    wrapper: Wrapper,
  });
  await waitFor(() => expect(result.current.loading).toBe(false));

  jest.mocked(saveOnboarding).mockResolvedValueOnce(completed);
  await act(async () => {
    expect(
      await result.current.save({
        status: "completed",
        focusIds: ["planning"],
        currentStep: "done",
        tourCompleted: true,
        upgradeOutcome: "continued_free",
      }),
    ).toBe(true);
  });
  expect(result.current.state).toEqual(completed);

  jest.mocked(saveOnboarding).mockRejectedValueOnce(new Error("offline"));
  await act(async () => {
    expect(
      await result.current.save({
        status: "pending",
        focusIds: ["planning"],
        currentStep: "tour",
        tourCompleted: false,
        upgradeOutcome: null,
      }),
    ).toBe(false);
  });
  expect(result.current.error).toBe("offline");
  expect(result.current.state).toEqual(completed);
});

test("starter activation prefills and focuses without sending", () => {
  const prefill = jest.fn();
  const focus = jest.fn();
  const capture = jest.fn();
  const haptic = jest.fn();

  activateOnboardingPrompt({
    id: "plan-week",
    prompt: "Plan my week",
    version: ONBOARDING_VERSION,
    prefill,
    focus,
    capture,
    haptic,
  });

  expect(prefill).toHaveBeenCalledWith("Plan my week");
  expect(focus).toHaveBeenCalledTimes(1);
  expect(capture).toHaveBeenCalledWith(
    "onboarding_first_prompt_selected",
    expect.objectContaining({ prompt_id: "plan-week", platform: "mobile" }),
  );
  expect(haptic).toHaveBeenCalledTimes(1);
});

test("mobile onboarding resumes character setup without replaying retired steps", () => {
  expect(ACTIVATION_STEPS).toEqual(["name", "character", "upgrade"]);
  expect(activationStepFor("name")).toBe("name");
  expect(activationStepFor("character")).toBe("character");
  for (const step of ["welcome", "focus", "tour", "upgrade", "done"] as const) {
    expect(activationStepFor(step)).toBe("upgrade");
  }
});

test.each([
  { motion: true, active: true, busy: false, expected: true },
  { motion: false, active: true, busy: false, expected: false },
  { motion: true, active: false, busy: false, expected: false },
  { motion: true, active: true, busy: true, expected: false },
])("welcome animation state is deterministic: %#", ({ expected, ...state }) => {
  expect(shouldAnimateWelcomeHero(state)).toBe(expected);
});

test("Pearl motion preserves the authored 2-second HOLD timeline", () => {
  expect(PEARL_MOTION_PATHS).toHaveLength(8);
  expect(PEARL_MOTION_SEQUENCE).toEqual([
    0, 4, 2, 7, 1, 5, 3, 6, 2, 0, 3, 7, 4, 1, 6, 5, 0, 2, 5, 7,
  ]);
  expect(PEARL_MOTION_FRAME_MS).toBe(100);
  expect(PEARL_MOTION_LOOP_MS).toBe(2_000);
  expect(getPearlTimelineFrameAt(0)).toBe(0);
  expect(getPearlTimelineFrameAt(100)).toBe(1);
  expect(getPearlTimelineFrameAt(1_999)).toBe(19);
  expect(getPearlTimelineFrameAt(2_000)).toBe(0);
});

test("launch and login share the Figma geometry", () => {
  expect(PEARL_LAUNCH_SYMBOL_SIZE).toBe(184);
  expect(PEARL_LAUNCH_HOLD_MS).toBe(220);
  expect(PEARL_LAUNCH_REVEAL_MS).toBe(480);
});
