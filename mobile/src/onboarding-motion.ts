import type { OnboardingStep } from "@/lib/onboarding/catalog";

export const ACTIVATION_MOTION = {
  enterMs: 220,
  exitMs: 120,
  risePx: 8,
} as const;

export const ACTIVATION_PROGRESS: Record<OnboardingStep, number> = {
  name: 0,
  welcome: 1,
  focus: 2,
  tour: 3,
  upgrade: 4,
  done: 4,
};

export function activationSceneKey(
  step: OnboardingStep,
  tourIndex = 0,
): string {
  return step === "tour" ? `${step}:${tourIndex}` : step;
}
