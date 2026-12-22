import { parseDollarInput, validBillDate } from "./report-policy";

export const billCadences = [
  { value: "monthly", label: "Monthly" },
  { value: "weekly", label: "Weekly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "semi_annual", label: "Semi-annual" },
  { value: "annual", label: "Annual" },
  { value: "one_time", label: "One-time" },
] as const;

export type BillEdit = {
  amount: number;
  nextDate: string;
  cadence: string;
  categoryId: string | null;
};

export type BillSuggestionAction =
  | { action: "accept" | "skip" | "dismiss"; revision?: string }
  | { action: "edit"; revision?: string; changes: BillEdit };

export type BillSuggestionPayload = {
  id: string;
  revision: string;
  fingerprint: string;
  name: string;
  amountLabel: string;
  categoryName: string | null;
  hitCount: number;
  sampleTxnIds: string[];
  samples: { id: string; dateLabel: string; amountLabel: string }[];
  lastSeenAt: string;
  lastSeenLabel: string;
  nextDateLabel: string;
  status: string;
  estimated: boolean;
} & BillEdit;

export function validateBillFields(input: {
  name?: string; categoryId?: string | null; amount?: number; cadence?: string; nextDate?: string | null;
}) {
  if (input.name !== undefined && !input.name.trim()) throw new Error("Enter a bill name.");
  if (input.categoryId !== undefined && !input.categoryId?.trim()) throw new Error("Choose a category.");
  if (input.amount !== undefined && (typeof input.amount !== "number" || input.amount <= 0 ||
    input.amount >= 1e12 || parseDollarInput(String(input.amount)) !== input.amount)) {
    throw new Error("Enter a positive amount in dollars and cents.");
  }
  if (input.cadence !== undefined && !billCadences.some((c) => c.value === input.cadence)) {
    throw new Error("Choose a valid frequency.");
  }
  if (input.nextDate != null && (!input.nextDate || !validBillDate(input.nextDate))) {
    throw new Error("Enter a valid due date (YYYY-MM-DD).");
  }
}

export function validatePredictionEdit(input: BillEdit, today: Date) {
  validateBillFields({ ...input, categoryId: input.categoryId ?? undefined });
  if (!input.amount || !input.cadence || input.cadence === "one_time" ||
    !input.nextDate || input.nextDate < today.toISOString().slice(0, 10)) {
    throw new Error("Enter an amount, recurring frequency and a due date today or later.");
  }
}
