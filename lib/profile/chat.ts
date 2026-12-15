import { profilePatch, type ProfileField } from "./validation.ts";

export type ProfileEdit = {
  readonly field: ProfileField;
  readonly value: string | null;
  readonly expected: string | null;
};

const labels = {
  displayName: "name|display name|preferred name",
  birthdate: "birthday|birthdate|birth date|date of birth",
  primaryResidence: "primary residence|home city|permanent home",
  nationality: "nationality",
  height: "height",
  eyeColor: "eye colou?r",
  hairColor: "hair colou?r",
  skinTone: "skin tone",
  weight: "weight",
  build: "build",
  gender: "gender",
  measurements: "measurements|clothing sizes",
  healthNotes: "health notes?|medical notes?",
  additionalHomes: "additional homes?|second home",
  planPreferences: "plan preferences|planning preferences",
} satisfies Record<ProfileField, string>;

const months = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/** No locale guesses, Date.parse rollovers, or invented years. */
function statedBirthdate(text: string) {
  if (/^\d{4}-\d\d-\d\d$/.test(text)) return text;
  const numeric = /^(\d\d?)[/-](\d\d?)[/-](\d{4})$/.exec(text);
  if (numeric) {
    const [, first, second, year] = numeric;
    if (+first <= 12 && +second <= 12) return null;
    const [month, day] = +first > 12 ? [second, first] : [first, second];
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  const parts = text.toLowerCase().replace(/(\d)(?:st|nd|rd|th)\b/, "$1")
    .replace(/[,.](?=\s)/g, "").split(/\s+/);
  if (parts.length !== 3 || !/^\d{4}$/.test(parts[2])) return null;
  const [month, day] = /^\d+$/.test(parts[0]) ? [parts[1], parts[0]] : parts;
  const index = months.findIndex(name => name === month || name.slice(0, 3) === month);
  if (index < 0 || !/^\d\d?$/.test(day)) return null;
  return `${parts[2]}-${String(index + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
}

const personalName = /^\p{L}[\p{L}\p{M}]*(?:[-'’ ]\p{L}[\p{L}\p{M}]*){0,6}$/u;
const city = /^\p{L}[\p{L}\p{M}]*(?:(?:[-'’ ]|, )\p{L}[\p{L}\p{M}]*){0,6}$/u;
const qualified = /\b(?:don['’]t|never|not|if|maybe|might|probably|pretend|example|fictional|temporary|temporarily|currently|visiting|staying|today|tonight|this week|for now|until|only|instead|or)\b/i;
const extraContext = /\b(?:for|during|since|while|right now|part time|next|this|and|but|unless|when|sometimes|because|used to)\b/i;
const personalClaim = new RegExp(
  `^(?:my (?:${Object.values(labels).join("|")})(?: is| are|['’]s|:)|i live in|i was born|call me|(?:set|change|update) my) `, "i",
);

/**
 * Only accept a complete assertion in the user's actual turn. A substring
 * selected by the model cannot establish the speaker, qualifiers or consent.
 * Unrecognized phrasing needs a clarification, not a guessed update.
 */
export function groundedProfileEdit(edit: ProfileEdit, message: string): boolean {
  const { field, value } = edit;
  if (!message || /["“”`<>?\n\r]/.test(message) || qualified.test(message)) return false;
  const text = message.trim().replace(/[.!]+$/, "")
    .replace(/^(?:(?:hi|hey|hello)(?: pearl)?[,! ]+)?(?:please )?(?:remember(?: that)? |save (?:this|that)[: ,]+)?/i, "")
    .replace(/[,!. ]+(?:please )?(?:remember (?:it|that|this)|save (?:it|that|this)(?: (?:to|in) my profile)?)$/i, "");
  const label = `(?:${labels[field]})`;
  if (value === null) {
    return new RegExp(`^(?:clear|remove|delete|forget) my ${label}(?: from my profile)?$`, "i").test(text);
  }
  if (!value || profilePatch({ [field]: value })[field] !== value) return false;
  const lead = new RegExp(
    `^(?:my ${label}(?: is| are|['’]s|:)|(?:set|change|update) my ${label} to) +`, "i",
  );
  const clauses = text.split(/(?:,? and |[.!;,] +)(?=my |i live in |i was born |call me )/i);
  if (clauses.some(clause => !personalClaim.test(clause))) return false;
  const claims = clauses.flatMap(clause => {
    if (lead.test(clause)) return [clause.replace(lead, "")];
    if (field === "birthdate" && /^i was born /i.test(clause)) return [clause.replace(/^i was born (?:on )?/i, "")];
    if (field === "displayName" && /^call me /i.test(clause)) return [clause.slice(8)];
    if (field === "primaryResidence" && /^i live in /i.test(clause)) return [clause.slice(10)];
    return [];
  });
  if (claims.length !== 1) return false;
  if (field === "birthdate") return statedBirthdate(claims[0]) === value;
  if (claims[0] !== value) return false;
  if (field === "displayName") return personalName.test(value) && !extraContext.test(value);
  if (field === "primaryResidence") return city.test(value) && !extraContext.test(value);
  return true;
}

/** Fail closed for new fields. Only ordinary name and city fills are automatic. */
export function profileNeedsApproval({ field, value, expected }: ProfileEdit) {
  return value === null || expected !== null ||
    (field !== "displayName" && field !== "primaryResidence");
}

export function profileApprovalPrompt({ field, expected, value }: ProfileEdit) {
  const label = field.replace(/[A-Z]/g, c => ` ${c.toLowerCase()}`);
  return `Change Profile ${label}?\nFrom: ${expected === null ? "(empty)" : JSON.stringify(expected)}\nTo: ${value === null ? "(clear)" : JSON.stringify(value)}`;
}
