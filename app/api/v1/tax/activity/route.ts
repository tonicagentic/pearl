import { z } from "zod";
import { prisma } from "@/lib/finance/prisma";
import { cents, check } from "@/lib/finance/tax/document-review";
import { upsertTaxYearProfile } from "@/lib/finance/tax/year-profile";
import { Conflict, deductionCents, forEdit, id, isBusiness, money, positive, revision, taxRequest } from "../year-setup/inputs";

const forms = {
  w2_wages: "w2", schedule_c: "schedule_c", rental: "schedule_e",
  k1_ordinary: "k1", k1_qbi: "k1", interest: "investments", tax_exempt: "investments",
  ordinary_dividends: "investments", qualified_dividend: "investments",
  ltcg: "investments", stcg: "investments",
} as const;
const activity = revision.extend({
  id: id.optional(), entityId: id, label: id, taxCharacter: z.enum(Object.keys(forms) as (keyof typeof forms)[]),
  formType: z.string().optional(), profit: money.optional(),
  grossReceipts: positive.nullish(), expenses: positive.nullish(),
  ssWages: positive.nullish(), medicareWages: positive.nullish(), qbiAmount: money.nullish(),
  notes: z.string().max(2000).nullish(), confirmSeparateIncome: z.boolean().optional(),
}).strict();

export function POST(request: Request) {
  return taxRequest(request, async () => {
    const input = activity.parse(await request.json());
    const { year, entityId, taxCharacter: kind, label } = input;
    const { activities, entities, gains, sales } = await forEdit(input);
    const existing = activities.find((a) => a.id === input.id);
    check(!input.id || existing, "Income not found in this year.");
    check(!existing?.posted, "Reopen the source document to correct this income.");
    const entity = entities.find((e) => e.id === entityId);
    check(entity, "Choose an individual or disregarded entity on this return.");
    const formType = forms[kind];
    check(!input.formType || input.formType === formType, "Check the form and income type.");
    const wages = kind === "w2_wages";
    const business = kind === "schedule_c";
    if (wages) {
      check(entity.taxClass === "individual", "Select an individual for W-2 wages.");
      check(input.ssWages != null && input.medicareWages != null, "Enter W-2 boxes 3 and 5, including zeros.");
    }
    const itemized = existing ? await prisma.taxBusinessExpense.findMany({ where: { activityId: existing.id } }) : [];
    check(itemized.every((e) => e.year === year), "Review mismatched expense years first.");
    const hasExpenses = itemized.length > 0;
    check(!hasExpenses || (business && existing?.entityId === entityId),
      "Clear itemized expenses before changing this business or entity.");
    let profit = input.profit;
    let deductions = null;
    if (business) {
      deductions = existing && isBusiness(existing) ? existing.expenses : null;
      if (hasExpenses) deductions = positive.parse(deductionCents(itemized) / 100);
      check(input.expenses == null || !hasExpenses || input.expenses === deductions,
        "Update deductions through itemized expenses.");
      deductions = input.expenses ?? deductions;
      if (input.grossReceipts != null) {
        profit = (cents(input.grossReceipts) - cents(deductions ?? 0)) / 100;
      } else {
        check(!deductions && !hasExpenses && existing?.grossReceipts == null, "Enter gross receipts before applying deductions.");
      }
    }
    check(profit != null, "Enter the income amount.");
    if (!["rental", "schedule_c", "k1_ordinary", "k1_qbi", "ltcg", "stcg"].includes(kind)) {
      check(profit >= 0, "Enter a nonnegative amount.");
    }

    const similar = activities.filter((a) => a.id !== input.id && a.entityId === entityId &&
      (a.taxCharacter === kind || (!a.taxCharacter && a.formType === formType) || (a.formType === "k1" && formType === "k1")));
    const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
    if (similar.some((a) => normalize(a.label) === normalize(label))) {
      throw new Conflict("This source is already recorded. Correct it or use a distinct source label.");
    }
    const sale = kind === "ltcg" || kind === "stcg";
    if (!input.confirmSeparateIncome && (similar.length || (sale && (sales.length || gains.length)))) {
      throw new Conflict("Review similar entries and confirm that this income is separate.");
    }
    const data = {
      year, entityId, taxCharacter: kind, formType, label, profit,
      grossReceipts: business ? input.grossReceipts ?? null : null, expenses: deductions,
      ssWages: wages ? input.ssWages : null, medicareWages: wages ? input.medicareWages : null,
      qbiAmount: business || kind === "k1_ordinary"
        ? (input.qbiAmount === undefined ? existing?.qbiAmount ?? null : input.qbiAmount) : null,
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    };
    const saved = existing ? await prisma.taxActivity.update({ where: { id: existing.id, year }, data })
      : await prisma.taxActivity.create({ data });
    if (business || (existing && isBusiness(existing))) {
      await upsertTaxYearProfile({ year, businessExpensesReviewedAt: null });
    }
    return { ok: true, activity: saved };
  });
}

export function DELETE(request: Request) {
  return taxRequest(request, async () => {
    const input = revision.extend({ id, entityId: id }).required().parse(await request.json());
    const { activities } = await forEdit(input);
    const row = activities.find((a) => a.id === input.id && a.entityId === input.entityId);
    check(row && !row.posted, "Choose manual income for this year and entity.");
    const rows = await prisma.taxBusinessExpense.findMany({ where: { activityId: row.id } });
    check(!rows.some((e) => e.amount || e.notes || e.year !== input.year), "Clear deductions before removing income.");
    await prisma.taxActivity.delete({ where: { id: row.id, year: input.year } });
    if (isBusiness(row)) await upsertTaxYearProfile({ year: input.year, businessExpensesReviewedAt: null });
    return { ok: true };
  });
}
