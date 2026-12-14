import { z } from "zod";
import { prisma } from "@/lib/finance/prisma";
import { cents, check, taxYear } from "@/lib/finance/tax/document-review";
import { upsertTaxYearProfile } from "@/lib/finance/tax/year-profile";
import { deductionCents, expensePayload, forEdit, id, isBusiness, positive, readInputs, revision, taxRequest } from "../year-setup/inputs";

export function GET(request: Request) {
  return taxRequest(request, async () => {
    const year = taxYear.parse(new URL(request.url).searchParams.get("year"));
    return expensePayload(await readInputs(year));
  });
}

const edit = revision.extend({
  activityId: id, entityId: id.optional(), amounts: z.record(z.string(), positive),
  replaceTotal: z.boolean().optional(),
}).strict();

export function PUT(request: Request) {
  return taxRequest(request, async () => {
    const input = edit.parse(await request.json());
    const { year, activityId, amounts } = input;
    const current = await forEdit(input);
    const business = current.activities.find((a) => a.id === activityId && isBusiness(a));
    check(business && (!input.entityId || input.entityId === business.entityId) &&
      current.entities.some((e) => e.id === business.entityId), "Choose a Schedule C business in this year and entity.");
    check(business.grossReceipts != null, "Enter gross receipts first. Net income may already include these deductions.");
    const rows = await prisma.taxBusinessExpense.findMany({ where: { activityId } });
    const valid = (category: string) => current.categories.some((c) => c.id === category);
    check(rows.every((row) => row.year === year && valid(row.category)), "Review mismatched expense records first.");
    check(Object.keys(amounts).length && Object.keys(amounts).every(valid), "Choose valid expense categories.");
    if (business.expenses && !rows.some((row) => row.amount)) {
      check(input.replaceTotal, "Confirm that the itemization replaces the existing expense total.");
    }
    // Missing categories are unchanged. Only an explicit zero clears a line.
    const next = current.categories.map(({ id: category }) => {
      const row = rows.find((r) => r.category === category);
      return { row, category, amount: amounts[category] ?? row?.amount ?? 0 };
    });
    const deductible = deductionCents(next);
    const total = positive.parse(deductible / 100);
    for (const { row, category, amount } of next) {
      if (amount === row?.amount && amount !== 0) continue;
      if (amount > 0) {
        await prisma.taxBusinessExpense.upsert({
          where: { activityId_category: { activityId, category } },
          create: { year, activityId, category, amount }, update: { amount },
        });
      } else if (row) {
        if (!row.notes) await prisma.taxBusinessExpense.delete({ where: { id: row.id } });
        else await prisma.taxBusinessExpense.update({ where: { id: row.id }, data: { amount: 0 } });
      }
    }
    await prisma.taxActivity.update({
      where: { id: activityId, year },
      data: { expenses: total || null, profit: (cents(business.grossReceipts) - deductible) / 100 },
    });
    await upsertTaxYearProfile({ year, businessExpensesReviewedAt: null });
    return expensePayload(await readInputs(year));
  });
}
