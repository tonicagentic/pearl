/** Max length for short identity fields (name, nationality, eye color, …). */
export const MAX_PROFILE_FIELD_LENGTH = 200;

/** Max length for measurements and health notes. */
export const MAX_PROFILE_NOTES_LENGTH = 2_000;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseBirthdate(value: string): Date | null {
  if (!ISO_DATE.test(value) || value.startsWith("0000-")) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  // JS normalizes dates such as February 30 into March.
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? parsed
    : null;
}

export class ProfileValidationError extends Error {}

export const PROFILE_FIELDS = [
  "displayName", "birthdate", "nationality", "height", "eyeColor",
  "hairColor", "skinTone", "weight", "build", "gender", "measurements",
  "healthNotes", "primaryResidence", "additionalHomes", "planPreferences",
] as const;
export type ProfileField = typeof PROFILE_FIELDS[number];
export type ProfileFormInput = Readonly<Partial<Record<ProfileField, string | null>>>;

/** Compare against what the user actually edited, not a later cache refresh. */
export function profileDiff(before: ProfileFormInput | null, form: ProfileFormInput) {
  const patch = profilePatch(form);
  const input: Partial<Record<ProfileField, string | null>> = {};
  const expected: Partial<Record<ProfileField, string | null>> = {};
  for (const field of PROFILE_FIELDS) {
    const value = patch[field];
    const previous = before?.[field] ?? null;
    if (value === undefined || value === previous) continue;
    input[field] = value;
    expected[field] = previous;
  }
  return { input, expected };
}

/** Keep omitted fields absent; only explicit null or blank text means clear. */
export function profilePatch(input: unknown): ProfileFormInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ProfileValidationError("Expected profile fields.");
  }
  const fields: Partial<Record<ProfileField, string | null>> = {};
  for (const field of PROFILE_FIELDS) {
    if (!Object.hasOwn(input, field)) continue;
    const value = (input as Record<string, unknown>)[field];
    if (value === undefined) continue;
    if (value !== null && typeof value !== "string") {
      throw new ProfileValidationError(`Invalid ${field}.`);
    }
    fields[field] = normalizeField(field, value);
  }
  return fields;
}

function normalizeField(field: ProfileField, raw: string | null | undefined) {
  const value = raw?.trim();
  if (!value) return null;
  if (field === "birthdate") {
    if (!ISO_DATE.test(value)) throw new ProfileValidationError("Birthdate must be YYYY-MM-DD.");
    const parsed = parseBirthdate(value);
    if (!parsed) {
      throw new ProfileValidationError("Birthdate must be a valid date.");
    }
    if (parsed.getTime() > Date.now()) {
      throw new ProfileValidationError("Birthdate cannot be in the future.");
    }
  }

  const limit = field === "measurements" || field === "healthNotes" || field === "planPreferences"
    ? MAX_PROFILE_NOTES_LENGTH : MAX_PROFILE_FIELD_LENGTH;
  if (value.length > limit) {
    throw new ProfileValidationError(`${field} must be at most ${limit} characters.`);
  }
  return value;
}

/** Full form shape; unlike profilePatch, omitted fields become null. */
export function normalizeProfileInput(input: ProfileFormInput): Required<ProfileFormInput> {
  return Object.fromEntries(PROFILE_FIELDS.map(field => [field, normalizeField(field, input[field])])) as Required<ProfileFormInput>;
}

/** Whole years of age from an ISO birthdate, or null. */
export function ageYearsFromBirthdate(
  birthdate: string | null | undefined,
  now: Date = new Date(),
): number | null {
  const born = birthdate && parseBirthdate(birthdate);
  if (!born) return null;
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  const month = now.getUTCMonth() - born.getUTCMonth();
  if (month < 0 || (month === 0 && now.getUTCDate() < born.getUTCDate())) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}
