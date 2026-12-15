import { z } from "zod";
import { formKind, lineFields } from "./tax/document-review.ts";

// This is a list of allowed user intents, not an HTTP request envelope.
// No credentials, bank operations, model calls or reconciliation flags.
const id = z.string().min(1).max(180);
const text = z.string().trim().min(1);
const note = z.string().nullable().optional();
const ref = id.nullable().optional();
const money = z.number().multipleOf(0.01).min(-999999999999).max(999999999999);
const name = { name: text };
const category = z.strictObject({ ...name, groupId: id });
const bill = z.strictObject({ ...name, categoryId: id, amount: money.nonnegative(), cadence: text.optional(),
  notes: note, nextDate: z.iso.date().nullable().optional() });
const contact = z.strictObject({ ...name, kind: text.optional(), notes: note });
const merchant = z.strictObject({ ...name, defaultContactId: ref, defaultCategoryId: ref, keys: z.array(text).optional() });
const rule = z.strictObject({ ...name, pattern: text, matchType: text.optional(), merchantId: ref,
  contactId: ref, categoryId: ref, why: note, enabled: z.boolean().optional() });
const entity = z.strictObject({ ...name, taxClass: text, notes: note });
const goal = z.strictObject({ ...name, kind: z.enum(["save", "spend"]).optional(), targetAmount: money.nonnegative(),
  fundedAmount: money.nonnegative().optional(), monthlySetAside: money.nonnegative().optional() });
const property = { ...name, notes: note, estimatedValue: money.nullable().optional() };
const home = z.strictObject({ ...property, occupancy: text.optional(), isPrimary: z.boolean().optional(),
  addressLine1: note, addressLine2: note, city: note, region: note, postalCode: note });
const vehicle = z.strictObject({ ...property, make: note, model: note, ownership: text.optional(), year: z.number().int().nullable().optional() });
const health = z.strictObject({ year: z.number().int(), carrier: text, planName: text, coverageType: text.optional(),
  premiumMonthly: money.nonnegative(), deductible: money.nullable().optional(), oopMax: money.nullable().optional(),
  hsaEligible: z.boolean().optional(), notes: note, categoryId: id.optional() });
const entry = { date: z.iso.date(), memo: note, amount: money.refine(n => n !== 0), type: z.enum(["expense", "income"]) };
const taxYear = z.number().int().min(2018).max(2100);
// Restrict nested input keys too: never journal identity fields, filed status
// or an arbitrary request body under the guise of a year-setup edit.
const taxInputs = z.strictObject({
  id: id.optional(), entityId: id.optional(), activityId: id.optional(), label: text.optional(),
  taxCharacter: text.optional(), confirmSeparateIncome: z.boolean().optional(),
  grossReceipts: money.optional(), profit: money.optional(), ssWages: money.optional(),
  medicareWages: money.optional(), qbiAmount: money.nullable().optional(),
  description: text.optional(), date: z.iso.date().nullable().optional(), term: text.optional(),
  proceeds: money.optional(), basis: money.optional(), amounts: z.record(text, money).optional(),
  replaceTotal: z.boolean().optional(), reviewed: z.boolean().optional(),
  filingStatus: text.optional(), residentState: text.optional(), residentLocality: note,
  partYearResident: z.boolean().optional(), hasDependents: z.boolean().optional(),
  hasW2: z.boolean().nullish(), hasSelfEmployment: z.boolean().nullish(), hasInvestments: z.boolean().nullish(),
  hasRental: z.boolean().nullish(), hasK1: z.boolean().nullish(), deductionMethod: text.optional(),
  priorYearFederalTax: money.optional(), priorYearStateTax: money.optional(), priorYearLocalTax: money.optional(),
  withholdingFederalYtd: money.optional(), withholdingStateYtd: money.optional(), withholdingLocalYtd: money.optional(),
  priorYearAgi: money.nullish(), priorYearStateAgi: money.nullish(),
});
const change = <K extends string, T extends z.ZodType>(op: K, data: T) =>
  z.strictObject({ op: z.literal(op), id, data });
const empty = z.strictObject({});
export const financeChange = z.discriminatedUnion("op", [
  change("transaction.create", z.strictObject({ ...entry, accountId: id, categoryId: ref, billId: ref })),
  change("transaction.patch", z.strictObject({ categoryId: ref, contactId: ref, merchantId: ref, billId: ref,
    why: note, type: text.optional(), counterpartyAccountId: ref })),
  change("transaction.correct", z.strictObject(entry)),
  change("transaction.delete", empty),
  change("category.create", category),
  change("category.patch", z.strictObject({ name: text.optional(), isArchived: z.boolean().optional() })),
  change("group.create", z.strictObject(name)),
  change("group.patch", z.strictObject({ name: text.optional(), code: note })),
  change("bill.create", bill),
  change("bill.patch", bill.partial().extend({ isActive: z.boolean().optional() })),
  change("contact.create", contact),
  change("contact.patch", contact.partial()),
  change("contact.delete", empty),
  change("merchant.create", merchant),
  change("merchant.patch", merchant.partial()),
  change("merchant.delete", empty),
  change("rule.create", rule),
  change("rule.patch", rule.partial().extend({ sortOrder: z.number().int().optional() })),
  change("rule.delete", empty),
  change("rules.reorder", z.strictObject({ orderedIds: z.array(id) })),
  change("entity.create", entity.extend({ ownerId: ref, percent: z.number().min(0).max(100).optional() })),
  change("entity.patch", entity.partial().extend({ slug: text.optional() })),
  change("goal.create", goal),
  change("goal.patch", goal.partial().extend({ isActive: z.boolean().optional() })),
  change("future.patch", z.strictObject({ monthlyContribution: money.nonnegative().optional(), strategyKey: text.optional() })),
  change("home.create", home),
  change("home.patch", home.partial()),
  change("line.patch", z.strictObject({ homeId: id, name: text.optional(), provider: note, amount: money.optional(),
    cadence: text.optional(), nextDate: note })),
  change("vehicle.create", vehicle),
  change("vehicle.patch", vehicle.partial().extend({ insuranceCarrier: note, insurancePolicyNumber: note,
    insuranceAmount: money.nullable().optional(), insuranceCadence: text.optional(), insuranceRenewsOn: note })),
  change("health.create", health),
  change("health.patch", health.partial()),
  change("profile.patch", z.strictObject({ filingStatus: text, residentState: text, legalName: note, occupation: note,
    addressLine1: note, addressLine2: note, city: note, state: note, zip: note, phone: note, spouseLegalName: note, notes: note })),
  // The individual tax input handlers validate the field sets and filing
  // constraints again under their existing tax-year lock.
  change("tax.edit", z.strictObject({ year: taxYear,
    intent: z.enum(["setup", "income", "removeIncome", "gain", "removeGain", "expenses", "review"]),
    values: taxInputs })),
  change("payment.create", z.strictObject({ year: taxYear, date: z.iso.date(), jurisdiction: text,
    amount: money.positive(), confirmed: z.literal(true) })),
  change("payment.delete", z.strictObject({ year: taxYear, confirmed: z.literal(true) })),
  change("form.create", z.strictObject({ year: taxYear, formKind, entityId: id, payerName: text.max(120), requestId: z.uuid() })),
  change("form.edit", z.strictObject({ year: taxYear, action: z.enum(["assign", "reject", "add", "edit"]),
    lineId: id.optional(), entityId: id.optional(), fields: lineFields.optional(),
    status: z.enum(["accepted", "rejected"]).optional() })),
]);
export type FinanceChange = z.infer<typeof financeChange>;
export type FinanceOp = FinanceChange["op"];

export function financeTarget(change: FinanceChange) {
  const kind = change.op.split(".")[0];
  if (kind === "rule" || kind === "rules") return { kind: "rules", id: "all" };
  return { kind, id: change.op === "tax.edit" ? String(change.data.year) : change.id };
}

export const financeWrite = z.strictObject({
  mutationId: id,
  change: financeChange,
  version: z.string().optional(),
  previous: id.optional(),
});
export type FinanceWrite = z.infer<typeof financeWrite>;
