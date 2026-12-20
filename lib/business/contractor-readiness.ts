export const CONTRACTOR_1099_THRESHOLD = 600;

export type PayeeReadinessStatus =
  | "ready"
  | "missing_w9"
  | "missing_tin"
  | "under_threshold"
  | "not_eligible";

export function taxYearWindow(year: number): { start: Date; end: Date } {
  return {
    start: new Date(Date.UTC(year, 0, 1, 0, 0, 0)),
    end: new Date(Date.UTC(year + 1, 0, 1, 0, 0, 0)),
  };
}

export function resolveReadinessStatus(input: {
  readonly is1099Eligible: boolean;
  readonly totalPaid: number;
  readonly w9Status: string;
  readonly hasTin: boolean;
  readonly threshold?: number;
}): PayeeReadinessStatus {
  const threshold = input.threshold ?? CONTRACTOR_1099_THRESHOLD;
  if (!input.is1099Eligible) return "not_eligible";
  if (input.totalPaid < threshold) return "under_threshold";
  if (!["received", "verified", "waived"].includes(input.w9Status)) return "missing_w9";
  if (!input.hasTin) return "missing_tin";
  return "ready";
}

export function emptyReadinessCounts(): Record<PayeeReadinessStatus, number> {
  return {
    ready: 0,
    missing_w9: 0,
    missing_tin: 0,
    under_threshold: 0,
    not_eligible: 0,
  };
}
