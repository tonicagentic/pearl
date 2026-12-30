export const ONBOARDING_VERSION = 2;

export const ONBOARDING_STATUSES = [
  "pending",
  "completed",
  "skipped",
] as const;

export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number];

export const ONBOARDING_STEPS = [
  "name",
  "welcome",
  "character",
  "focus",
  "tour",
  "upgrade",
  "done",
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export const ONBOARDING_UPGRADE_OUTCOMES = [
  "subscribed",
  "continued_free",
] as const;
export type OnboardingUpgradeOutcome =
  (typeof ONBOARDING_UPGRADE_OUTCOMES)[number];

export const ONBOARDING_FOCUS_OPTIONS = [
  {
    id: "planning",
    label: "Plan and organize",
    detail: "Priorities, routines, and decisions",
    promptIds: ["attention", "decision"],
  },
  {
    id: "writing",
    label: "Write and create",
    detail: "Drafts, proposals, and polished work",
    promptIds: ["deliverable", "email"],
  },
  {
    id: "research",
    label: "Research and decide",
    detail: "Grounded research and clear tradeoffs",
    promptIds: ["market", "decision"],
  },
  {
    id: "projects",
    label: "Move projects forward",
    detail: "Goals, next steps, and client work",
    promptIds: ["attention", "deliverable"],
  },
  {
    id: "inbox",
    label: "Stay on top of work",
    detail: "Inbox, calendar, and follow-ups",
    promptIds: ["email", "attention"],
  },
  {
    id: "finances",
    label: "Understand my finances",
    detail: "Spending, planning, and money decisions",
    promptIds: ["decision", "attention"],
  },
] as const;

export type OnboardingFocusId =
  (typeof ONBOARDING_FOCUS_OPTIONS)[number]["id"];

const focusIds = new Set<string>(
  ONBOARDING_FOCUS_OPTIONS.map((option) => option.id),
);
const statuses = new Set<string>(ONBOARDING_STATUSES);
const steps = new Set<string>(ONBOARDING_STEPS);
const upgradeOutcomes = new Set<string>(ONBOARDING_UPGRADE_OUTCOMES);

export class OnboardingValidationError extends Error {}

export type OnboardingPatch = {
  readonly status: OnboardingStatus;
  readonly focusIds: readonly OnboardingFocusId[];
  readonly currentStep: OnboardingStep;
  readonly tourCompleted: boolean;
  readonly upgradeOutcome: OnboardingUpgradeOutcome | null;
};

export type OnboardingState = OnboardingPatch & {
  readonly version: number;
  readonly completedAt: string | null;
  readonly skippedAt: string | null;
  readonly updatedAt: string | null;
};

export function pendingOnboardingState(): OnboardingState {
  return {
    version: ONBOARDING_VERSION,
    status: "pending",
    focusIds: [],
    currentStep: "name",
    tourCompleted: false,
    upgradeOutcome: null,
    completedAt: null,
    skippedAt: null,
    updatedAt: null,
  };
}

export function parseOnboardingPatch(input: unknown): OnboardingPatch {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new OnboardingValidationError("Expected onboarding fields.");
  }

  const record = input as Record<string, unknown>;
  if (typeof record.status !== "string" || !statuses.has(record.status)) {
    throw new OnboardingValidationError("Invalid onboarding status.");
  }

  const rawFocusIds = record.focusIds ?? [];
  if (
    !Array.isArray(rawFocusIds) ||
    rawFocusIds.some((id) => typeof id !== "string" || !focusIds.has(id))
  ) {
    throw new OnboardingValidationError("Invalid onboarding focus.");
  }

  const uniqueFocusIds = [...new Set(rawFocusIds)] as OnboardingFocusId[];
  if (uniqueFocusIds.length !== rawFocusIds.length) {
    throw new OnboardingValidationError(
      "Onboarding focus choices must be unique.",
    );
  }
  if (uniqueFocusIds.length > ONBOARDING_FOCUS_OPTIONS.length) {
    throw new OnboardingValidationError("Too many onboarding focus choices.");
  }

  if (typeof record.currentStep !== "string" || !steps.has(record.currentStep)) {
    throw new OnboardingValidationError("Invalid onboarding step.");
  }
  if (typeof record.tourCompleted !== "boolean") {
    throw new OnboardingValidationError("Invalid tour completion state.");
  }
  const rawUpgradeOutcome = record.upgradeOutcome;
  if (
    rawUpgradeOutcome !== null &&
    (typeof rawUpgradeOutcome !== "string" ||
      !upgradeOutcomes.has(rawUpgradeOutcome))
  ) {
    throw new OnboardingValidationError("Invalid upgrade outcome.");
  }
  if (record.status === "pending" && rawUpgradeOutcome !== null) {
    throw new OnboardingValidationError(
      "Upgrade outcome requires completed onboarding.",
    );
  }
  if (record.status === "completed" && rawUpgradeOutcome === null) {
    throw new OnboardingValidationError(
      "Completed onboarding requires an upgrade outcome.",
    );
  }

  return {
    status: record.status as OnboardingStatus,
    focusIds: uniqueFocusIds,
    currentStep: record.currentStep as OnboardingStep,
    tourCompleted: record.tourCompleted,
    upgradeOutcome: rawUpgradeOutcome as OnboardingUpgradeOutcome | null,
  };
}

export function rankOnboardingPrompts<T extends { readonly id: string }>(
  prompts: readonly T[],
  selectedFocusIds: readonly string[],
): readonly T[] {
  if (selectedFocusIds.length === 0) return prompts;

  const score = new Map<string, number>();
  selectedFocusIds.forEach((focusId, focusIndex) => {
    const option = ONBOARDING_FOCUS_OPTIONS.find(
      (candidate) => candidate.id === focusId,
    );
    option?.promptIds.forEach((promptId, promptIndex) => {
      score.set(
        promptId,
        (score.get(promptId) ?? 0) +
          (ONBOARDING_FOCUS_OPTIONS.length - focusIndex) * 10 -
          promptIndex,
      );
    });
  });

  return prompts
    .map((prompt, index) => ({
      prompt,
      index,
      score: score.get(prompt.id) ?? 0,
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ prompt }) => prompt);
}
