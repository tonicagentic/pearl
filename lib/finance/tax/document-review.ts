import { z } from "zod";

export class ReviewError extends Error {}

export function check(value: unknown, message: string): asserts value {
  if (!value) throw new ReviewError(message);
}

export const taxYear = z.union([z.number(), z.string().regex(/^\d{4}$/)])
  .transform(Number).pipe(z.number().int().min(2018).max(new Date().getFullYear() + 1));
export const formKind = z.enum(["w2", "1099_nec", "1099_div", "1099_int", "1099_b", "consolidated_1099", "other"]);
export const character = z.enum([
  "w2_wages", "schedule_c", "interest", "tax_exempt", "ordinary_dividends",
  "qualified_dividend", "federal", "CA", "NY", "CO", "NYC",
]);
export const target = z.enum(["activity", "capital_gain", "withholding"]);
const money = z.number().min(0).max(999_999_999_999.99)
  .refine((n) => Number(n.toFixed(2)) === n, "Enter USD with at most two decimal places");
export const lineFields = z.object({
  target,
  taxCharacter: character.nullable(),
  label: z.string().trim().max(160).nullable(),
  amount: money.nullable(),
  ssWages: money.nullable(),
  medicareWages: money.nullable(),
  proceeds: money.nullable(),
  basis: money.nullable(),
  term: z.enum(["short", "long"]).nullable(),
  date: z.iso.date().nullable(),
});
export type Fields = z.infer<typeof lineFields>;
export type Line = Fields & {
  id: string;
  status: string;
  entityId: string | null;
  sourceBox: string | null;
  committedActivityId: string | null;
  committedCapitalGainId: string | null;
};
export type Profile = {
  residentState: string | null;
  residentLocality: string | null;
  withholdingFederalYtd: number;
  withholdingStateYtd: number;
  withholdingLocalYtd: number;
};
export const cents = (value: number) => Math.round(value * 100);
const withholdingCodes = ["federal", "CA", "NY", "CO", "NYC"];

export function validateLine(line: Fields, year: number, profile: Profile | null, taxClass: string) {
  const { taxCharacter: kind } = line;
  check(lineFields.safeParse(line).success && line.label?.trim(), "Check the label, amounts and date.");
  check(!line.date || line.date.startsWith(`${year}-`), `Date must be in ${year}.`);
  if (line.target === "capital_gain") {
    check(!kind && line.proceeds != null && line.basis != null && line.term,
      "Confirm proceeds, cost basis (enter 0 only if verified) and holding term.");
    return;
  }
  check(line.amount != null && kind, "Choose a box and enter its amount.");
  if (line.target === "withholding") {
    check(withholdingCodes.includes(kind) && profile &&
      (kind === "federal" || (kind === "NYC" ? profile.residentLocality === "NYC" &&
        profile.residentState === "NY" : kind === profile.residentState)),
    "Confirm this withholding jurisdiction in year setup. Other jurisdictions need separate review.");
    return;
  }
  check(!withholdingCodes.includes(kind), "Withholding cannot be posted as income.");
  if (kind === "w2_wages") {
    check(taxClass === "individual", "Select an individual for W-2 wages.");
    check(line.ssWages != null && line.medicareWages != null, "Confirm W-2 boxes 3 and 5, including any zeros.");
  }
}

/** Box 1b is a subset of 1a. The engine consumes two disjoint amounts. */
export function postingAmount(line: Line, accepted: Line[]) {
  if (line.taxCharacter !== "ordinary_dividends") return line.amount;
  const qualified = accepted.find((row) => row.taxCharacter === "qualified_dividend");
  return (cents(line.amount!) - cents(qualified?.amount ?? 0)) / 100;
}

export function validateBatch(lines: Line[], year: number, entityId: string, taxClass: string, profile: Profile | null) {
  check(lines.every((line) => ["accepted", "rejected"].includes(line.status)
    && !line.committedActivityId && !line.committedCapitalGainId),
  "Review every line before committing. Previously posted lines cannot be posted again.");
  const accepted = lines.filter((line) => line.status === "accepted");
  check(accepted.length, "Accept at least one line.");
  const seen = new Set<string>();
  for (const line of accepted) {
    check(line.entityId === entityId, "Confirm the entity on each accepted line.");
    validateLine(line, year, profile, taxClass);
    // One summary per term; never post a summary plus its underlying lots.
    const key = line.taxCharacter ?? line.term!;
    check(!seen.has(key), "Duplicate box or holding term. Use one total per box and term for this payer.");
    seen.add(key);
  }
  if (seen.has("qualified_dividend")) {
    const total = accepted.find((row) => row.taxCharacter === "ordinary_dividends");
    check(total && postingAmount(total, accepted)! >= 0, "Confirm 1099-DIV box 1a. Box 1b cannot exceed it.");
  }
  return accepted;
}

export type WithholdingChange = { code: string; before: number; after: number };

/** Year setup holds a total, not an extra payment. Replace only reviewed jurisdictions. */
export function withholdingChanges(lines: Line[], profile: Profile | null, committed: Record<string, number>) {
  return lines.filter((line) => line.target === "withholding" && line.status === "accepted").map((line) => {
    const code = line.taxCharacter!;
    const before = code === "federal" ? profile?.withholdingFederalYtd
      : code === "NYC" ? profile?.withholdingLocalYtd : profile?.withholdingStateYtd;
    return { code, before: before ?? 0, after: (cents(committed[code] ?? 0) + cents(line.amount!)) / 100 };
  });
}
