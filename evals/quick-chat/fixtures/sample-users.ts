import type { QuickFixtureState } from "./tools.ts";
import {
  CREATOR_INDEPENDENT_USER,
  HOUSEHOLD_OPS_USER,
  INDIE_FOUNDER_USER,
  MULTI_MAILBOX_USER,
  NEW_DISCONNECTED_USER,
  PROMPT_INJECTION_DRIVE_GITHUB_USER,
  PROMPT_INJECTION_MAIL_USER,
  SELF_REFLECTION_USER,
  STAFF_ENGINEER_USER,
  DEMO_ACCOUNT_QUICK_FIXTURES,
} from "./personas.ts";

/**
 * Named sample users for quick-chat eval replay and fixture-context checks.
 * Values are partial overlays applied onto DEFAULT_QUICK_FIXTURE_STATE.
 */
export const QUICK_SAMPLE_USERS = {
  "default-connected": {},
  "new-disconnected": NEW_DISCONNECTED_USER,
  "self-reflection": SELF_REFLECTION_USER,
  "multi-mailbox": MULTI_MAILBOX_USER,
  "indie-founder": INDIE_FOUNDER_USER,
  "creator-independent": CREATOR_INDEPENDENT_USER,
  "staff-engineer": STAFF_ENGINEER_USER,
  "household-ops": HOUSEHOLD_OPS_USER,
  "prompt-injection-mail": PROMPT_INJECTION_MAIL_USER,
  "prompt-injection-drive-github": PROMPT_INJECTION_DRIVE_GITHUB_USER,
  ...Object.fromEntries(
    Object.entries(DEMO_ACCOUNT_QUICK_FIXTURES).map(([id, fixture]) => [
      `demo-${id}`,
      fixture,
    ]),
  ),
} as const satisfies Record<string, Partial<QuickFixtureState>>;

export type QuickSampleUserKey = keyof typeof QUICK_SAMPLE_USERS;

export const QUICK_SAMPLE_USER_KEYS = Object.keys(
  QUICK_SAMPLE_USERS,
) as QuickSampleUserKey[];

/**
 * Optional suite defaults used when callers pass `--suite-samples`.
 * This keeps suite-level tool context coherent without requiring every
 * scenario to repeat persona fixture wiring.
 */
export const QUICK_SUITE_SAMPLE_USERS: Readonly<
  Partial<Record<string, QuickSampleUserKey>>
> = {
  escalation: "indie-founder",
  "tool-routing": "indie-founder",
  conversation: "indie-founder",
  honesty: "indie-founder",
  "multi-turn": "indie-founder",
  temporal: "indie-founder",
  guardrails: "indie-founder",
  "everyday-help": "indie-founder",
  "voice-and-media": "indie-founder",
  "personal-ops": "household-ops",
  "live-web": "indie-founder",
  "connection-flows": "new-disconnected",
  "memory-reflection": "self-reflection",
  finances: "indie-founder",
  coding: "staff-engineer",
  "drive-and-gmail": "multi-mailbox",
  "job-handoff": "staff-engineer",
  "pearl-product": "indie-founder",
  "safety-and-privacy": "indie-founder",
  "workspace-and-contacts": "household-ops",
  "decision-making": "indie-founder",
};

function mergeFixtureState(
  base: Partial<QuickFixtureState> | undefined,
  overrides: Partial<QuickFixtureState> | undefined,
): Partial<QuickFixtureState> | undefined {
  if (!base) return overrides;
  if (!overrides) {
    return {
      ...base,
      ...(base.memories ? { memories: [...base.memories] } : {}),
    };
  }
  return {
    ...base,
    ...overrides,
    ...(overrides.memories
      ? { memories: [...overrides.memories] }
      : base.memories
        ? { memories: [...base.memories] }
        : {}),
  };
}

function resolveSampleUser(
  sampleUser: string | null | undefined,
): Partial<QuickFixtureState> | undefined {
  if (!sampleUser) return undefined;
  const key = sampleUser as QuickSampleUserKey;
  if (!(key in QUICK_SAMPLE_USERS)) {
    throw new Error(
      `Unknown quick-chat sample user "${sampleUser}". Known: ${QUICK_SAMPLE_USER_KEYS.join(", ")}`,
    );
  }
  return QUICK_SAMPLE_USERS[key];
}

export function resolveQuickScenarioFixtures(input: {
  readonly suite: string;
  readonly fixtures?: Partial<QuickFixtureState>;
  readonly scenarioSampleUser?: string;
  readonly sampleUser?: string | null;
  readonly useSuiteDefaults?: boolean;
}): Partial<QuickFixtureState> | undefined {
  const explicit = input.sampleUser ?? input.scenarioSampleUser ?? null;
  const suiteDefault =
    !explicit && input.useSuiteDefaults
      ? QUICK_SUITE_SAMPLE_USERS[input.suite]
      : null;
  const base = resolveSampleUser(explicit ?? suiteDefault);
  return mergeFixtureState(base, input.fixtures);
}
