import assert from "node:assert/strict";
import { test } from "node:test";

import {
  OnboardingValidationError,
  parseOnboardingPatch,
  pendingOnboardingState,
  rankOnboardingPrompts,
} from "../lib/onboarding/catalog.ts";

test("pending onboarding state is versioned and empty", () => {
  assert.deepEqual(pendingOnboardingState(), {
    version: 2,
    status: "pending",
    focusIds: [],
    currentStep: "name",
    tourCompleted: false,
    upgradeOutcome: null,
    completedAt: null,
    skippedAt: null,
    updatedAt: null,
  });
});

test("onboarding patch accepts known unique focus choices", () => {
  assert.deepEqual(
    parseOnboardingPatch({
      status: "completed",
      focusIds: ["planning", "research"],
      currentStep: "done",
      tourCompleted: true,
      upgradeOutcome: "continued_free",
    }),
    {
      status: "completed",
      focusIds: ["planning", "research"],
      currentStep: "done",
      tourCompleted: true,
      upgradeOutcome: "continued_free",
    },
  );
});

test("onboarding patch rejects unknown and duplicate focus choices", () => {
  assert.throws(
    () =>
      parseOnboardingPatch({
        status: "completed",
        focusIds: ["unknown"],
        currentStep: "done",
        tourCompleted: true,
        upgradeOutcome: "continued_free",
      }),
    OnboardingValidationError,
  );
  assert.throws(
    () =>
      parseOnboardingPatch({
        status: "completed",
        focusIds: ["planning", "planning"],
        currentStep: "done",
        tourCompleted: true,
        upgradeOutcome: "continued_free",
      }),
    OnboardingValidationError,
  );
});

test("character setup can resume with the selected focus choices", () => {
  const progress = {
    status: "pending",
    focusIds: ["research", "planning"],
    currentStep: "character",
    tourCompleted: false,
    upgradeOutcome: null,
  };
  assert.deepEqual(parseOnboardingPatch(progress), progress);
});

test("onboarding stays pending until an upgrade outcome is selected", () => {
  assert.deepEqual(
    parseOnboardingPatch({
      status: "pending",
      focusIds: ["writing"],
      currentStep: "tour",
      tourCompleted: false,
      upgradeOutcome: null,
    }).currentStep,
    "tour",
  );
  assert.throws(
    () =>
      parseOnboardingPatch({
        status: "completed",
        focusIds: [],
        currentStep: "done",
        tourCompleted: true,
        upgradeOutcome: null,
      }),
    OnboardingValidationError,
  );
});

test("prompt ranking is stable and follows selected focus order", () => {
  const prompts = [
    { id: "attention" },
    { id: "decision" },
    { id: "market" },
    { id: "email" },
    { id: "deliverable" },
  ] as const;

  assert.deepEqual(
    rankOnboardingPrompts(prompts, ["writing", "research"]).map(
      (prompt) => prompt.id,
    ),
    ["deliverable", "email", "market", "decision", "attention"],
  );
  assert.equal(rankOnboardingPrompts(prompts, []), prompts);
});
