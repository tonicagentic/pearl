import { privateFact } from "@/lib/memory/facts";
import { normalizeMemoryText } from "@/lib/memory/file-document";
import type { CitationGroup } from "@/lib/memory/import-citations";
import { detectPrivateClasses } from "@/lib/privacy/redact";
import { PROFILE_FIELDS, profilePatch, type ProfileField, type ProfileFormInput } from "@/lib/profile/validation";

export const fieldLabels = {
  displayName: "Name",
  birthdate: "Birthdate",
  primaryResidence: "Primary residence",
  additionalHomes: "Additional homes",
  nationality: "Nationality",
  gender: "Gender",
  height: "Height",
  weight: "Weight",
  eyeColor: "Eye color",
  hairColor: "Hair color",
  skinTone: "Skin tone",
  build: "Build",
  measurements: "Measurements",
  healthNotes: "Health notes",
  planPreferences: "Plan preferences",
} satisfies Record<keyof ProfileFormInput, string>;

export type Field = ProfileField;
export const fields = PROFILE_FIELDS;
export const CHUNK_SIZE = 10;

export type ProfileChange = {
  type: "profile";
  field: Field;
  before: string | null;
  after: string;
  approved: true;
};
export type ImportItem = ProfileChange | { type: "memory"; text: string; pinned: boolean };
export type ImportProgress = {
  receipt: string;
  count: number;
  processed: number;
  skipped: number;
  failed: boolean;
};

export type ReviewRow = CitationGroup & {
  id: number;
  text: string;
  field: Field | null;
  approved: boolean;
  pinned: boolean;
};

// Suggestions only, never a write. Keep partial/ambiguous dates visible as
// proposed values until the reviewer supplies a valid ISO date or rejects it.
const patterns: [Field, RegExp][] = [
  ["birthdate", /^(?:birth(?:day|date)|date of birth|dob|(?:i was |(?:the )?user was )?born(?: on)?)\b/i],
  ["displayName", /^(?:display name|(?:full |first |preferred )?name|i go by|(?:the )?user (?:goes by|is named)|call me)\b/i],
  ["primaryResidence", /^(?:i live in|(?:the )?user lives in|lives in|(?:i am |(?:the )?user is )?based in|primary residence)\b/i],
  ...fields.map((field): [Field, RegExp] => [field, new RegExp(`^${fieldLabels[field]}\\s*(?:is\\b|:)`, "i")]),
];

export function suggestProfile(text: string) {
  const claim = text.replace(/^(?:my|(?:the )?user['’]s)\s+/i, "");
  for (const [field, pattern] of patterns) {
    const match = pattern.exec(claim);
    if (!match) continue;
    const value = claim.slice(match[0].length).replace(/^\s*(?:(?:is|on)\s+|[:=-]\s*)?/i, "").replace(/\.$/, "");
    return { field, text: value };
  }
  return null;
}

export function reviewRow(group: CitationGroup, id: number): ReviewRow {
  const suggestion = group.variants.map(suggestProfile).find(Boolean);
  return {
    ...group, id, text: suggestion?.text ?? group.variants[0],
    field: suggestion?.field ?? null, approved: false, pinned: false,
  };
}

export function validateItem(item: ImportItem) {
  if (item.type === "memory") {
    const text = normalizeMemoryText(item.text);
    if (privateFact(text) || suggestProfile(text)) throw new Error("Remove private details or review identity changes in Profile.");
    return;
  }
  const { field, after } = item;
  if (detectPrivateClasses(after).includes("credential")) throw new Error("Remove secrets before importing.");
  const value = profilePatch({ [field]: after })[field];
  if (!value || value !== after || value === item.before) throw new Error("Enter a new Profile value.");
}

// Construct the wire payload by allowlist, never by serializing review state.
export function approvedItems(rows: ReviewRow[], profile: ProfileFormInput): ImportItem[] {
  const items: ImportItem[] = [];
  const seen = new Set<Field>();
  for (const { field, text, approved, pinned } of rows) {
    if (!approved) continue;
    if (field && seen.has(field)) throw new Error(`Approve only one value for ${fieldLabels[field]}.`);
    if (field) seen.add(field);
    const item: ImportItem = field
      ? { type: "profile", field, before: profile[field] ?? null, after: text.trim(), approved: true }
      : { type: "memory", text: normalizeMemoryText(text), pinned };
    validateItem(item);
    items.push(item);
  }
  return items;
}
