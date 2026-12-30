import type { OnboardingStep } from "@/lib/onboarding/catalog";

export const ACTIVATION_MOTION = {
  enterMs: 220,
  exitMs: 120,
  risePx: 8,
} as const;

export const ACTIVATION_STEPS = ["name", "character", "upgrade"] as const;
export type ActivationStep = (typeof ACTIVATION_STEPS)[number];

/**
 * Mobile onboarding is name → character → upgrade. Accounts saved on a retired step
 * (welcome, focus, tour) already gave their name, so they resume at upgrade.
 */
export function activationStepFor(step: OnboardingStep): ActivationStep {
  return step === "name" || step === "character" ? step : "upgrade";
}
