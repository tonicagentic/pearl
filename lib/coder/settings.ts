export const CODER_MODEL_MODES = ["auto", "fast", "frontier"] as const;
export type CoderModelMode = (typeof CODER_MODEL_MODES)[number];

export const CODER_PR_MODES = ["draft", "ready"] as const;
export type CoderPrMode = (typeof CODER_PR_MODES)[number];

export const CODER_PUSH_APPROVALS = ["ask", "auto"] as const;
export type CoderPushApproval = (typeof CODER_PUSH_APPROVALS)[number];

export type CoderSettings = {
  readonly modelMode: CoderModelMode;
  readonly prMode: CoderPrMode;
  readonly pushApproval: CoderPushApproval;
  readonly defaultRepo: string | null;
};

export const DEFAULT_CODER_SETTINGS: CoderSettings = {
  modelMode: "auto",
  prMode: "draft",
  pushApproval: "ask",
  defaultRepo: null,
};

export type CoderSettingsPatch = {
  modelMode?: CoderModelMode;
  prMode?: CoderPrMode;
  pushApproval?: CoderPushApproval;
  defaultRepo?: string | null;
};

export class CoderSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CoderSettingsError";
  }
}

const REPO_SLUG_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function normalizeDefaultRepo(
  raw: string | null | undefined,
  strict: boolean,
): string | null {
  if (raw == null) return null;
  const trimmed = raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  if (!trimmed) return null;
  if (!REPO_SLUG_PATTERN.test(trimmed)) {
    if (strict) {
      throw new CoderSettingsError(
        'Default repo must be in "owner/repo" format.',
      );
    }
    return null;
  }
  return trimmed;
}

/** Keep stored values that are still allowed; replace anything else with defaults. */
export function coerceCoderSettings(input: {
  modelMode?: string | null;
  prMode?: string | null;
  pushApproval?: string | null;
  defaultRepo?: string | null;
}): CoderSettings {
  return {
    modelMode: pickEnum(
      input.modelMode,
      CODER_MODEL_MODES,
      DEFAULT_CODER_SETTINGS.modelMode,
    ),
    prMode: pickEnum(
      input.prMode,
      CODER_PR_MODES,
      DEFAULT_CODER_SETTINGS.prMode,
    ),
    pushApproval: pickEnum(
      input.pushApproval,
      CODER_PUSH_APPROVALS,
      DEFAULT_CODER_SETTINGS.pushApproval,
    ),
    defaultRepo: normalizeDefaultRepo(input.defaultRepo, false),
  };
}

export function normalizeCoderSettings(
  input: Partial<CoderSettings>,
): CoderSettings {
  return {
    modelMode: oneOfEnum(
      input.modelMode,
      CODER_MODEL_MODES,
      DEFAULT_CODER_SETTINGS.modelMode,
      "Model",
    ),
    prMode: oneOfEnum(
      input.prMode,
      CODER_PR_MODES,
      DEFAULT_CODER_SETTINGS.prMode,
      "Pull requests",
    ),
    pushApproval: oneOfEnum(
      input.pushApproval,
      CODER_PUSH_APPROVALS,
      DEFAULT_CODER_SETTINGS.pushApproval,
      "Push approvals",
    ),
    defaultRepo: normalizeDefaultRepo(input.defaultRepo, true),
  };
}

function pickEnum<T extends string>(
  value: string | null | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  if (!value || !(allowed as readonly string[]).includes(value)) {
    return fallback;
  }
  return value as T;
}

function oneOfEnum<T extends string>(
  value: T | undefined,
  allowed: readonly T[],
  fallback: T,
  label: string,
): T {
  if (value === undefined) return fallback;
  if (!(allowed as readonly string[]).includes(value)) {
    throw new CoderSettingsError(`${label} must be ${allowed.join(", ")}.`);
  }
  return value;
}
