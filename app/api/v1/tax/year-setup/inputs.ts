import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { financeTaxYearProfiles, getDb, getUserId, withUserDb } from "@/lib/finance/db";
import { prisma } from "@/lib/finance/prisma";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { committedWithholding, documentLines, lockProfile } from "@/lib/finance/tax/document-records";
import { cents, check, ReviewError, taxYear } from "@/lib/finance/tax/document-review";
import { BUSINESS_EXPENSE_CATEGORIES } from "@/lib/finance/tax/types";
import { getOrCreateTaxYearProfile } from "@/lib/finance/tax/year-profile";

export const revision = z.object({ year: taxYear, revision: z.string().optional() });
export const id = z.string().trim().min(1).max(160);
export const money = z.number().min(-999_999_999_999.99).max(999_999_999_999.99)
  .refine((n) => Number(n.toFixed(2)) === n, "Enter USD with at most two decimal places.");
export const positive = money.nonnegative();
export const filingStatus = z.enum(["single", "mfj", "mfs", "hoh"]);
export const stateCode = z.string().trim().toUpperCase().refine((code) =>
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ").includes(code),
  "Enter a US state code.");

export const agiSupported = "priorYearAgi" in financeTaxYearProfiles && "priorYearStateAgi" in financeTaxYearProfiles;

export class Conflict extends Error {}

/** Catch outside withUserDb so even late failures roll back the entire edit. */
export async function taxRequest(request: Request, run: () => Promise<unknown>) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  try {
    const result = await withUserDb(session.user.id, run);
    if (request.method !== "GET") {
      revalidatePath("/finances");
      revalidatePath("/taxes");
      revalidatePath("/");
    }
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof z.ZodError) {
      const issue = err.issues[0];
      return Response.json({ error: `${issue.path.join(".") || "Input"}: ${issue.message}` }, { status: 400 });
    }
    if (err instanceof Conflict || err instanceof ReviewError || err instanceof SyntaxError) {
      return Response.json({ error: err instanceof SyntaxError ? "Invalid request." : err.message },
        { status: err instanceof Conflict ? 409 : 400 });
    }
    return Response.json({ error: "Tax inputs unavailable. Refresh and try again." }, { status: 500 });
  }
}

export function isBusiness(row: { formType: string; taxCharacter: string }) {
  return row.formType === "schedule_c" && (!row.taxCharacter || row.taxCharacter === "schedule_c");
}

export function deductionCents(rows: { category: string; amount: number }[]) {
  return rows.reduce((sum, { category, amount }) => {
    check(BUSINESS_EXPENSE_CATEGORIES.some((c) => c.id === category) && amount >= 0,
      "Review unmatched or negative expenses first.");
    return sum + (category === "meals" ? Math.round(cents(amount) / 2) : cents(amount));
  }, 0);
}

/** Use the same row lock as document commits. The additional transaction lock
 * serializes initial setup, when there's no profile row to lock yet. */
export async function readInputs(year: number) {
  await getDb().execute(sql`select pg_advisory_xact_lock(hashtext(${getUserId()}), ${year})`);
  await lockProfile(year);
  const profile = await getOrCreateTaxYearProfile(year);
  const lines = await documentLines(year);
  const entities = await prisma.entity.findMany({
    where: { taxClass: { in: ["individual", "disregarded"] } },
    select: { id: true, name: true, taxClass: true }, orderBy: { id: "asc" },
  });
  const options = { where: { year }, orderBy: { id: "asc" } } as const;
  const activities = await prisma.taxActivity.findMany(options);
  const gains = await prisma.taxCapitalGain.findMany(options);
  const expenses = await prisma.taxBusinessExpense.findMany({
    ...options, select: { activityId: true, category: true, amount: true },
  });
  const sales = await prisma.taxEvent.findMany({
    ...options, where: { year, type: "security_sale" },
    select: { id: true, date: true, proceeds: true, basis: true, term: true, amount: true },
  });
  const data = {
    year, profile, entities, expenses, sales, categories: BUSINESS_EXPENSE_CATEGORIES,
    agiSupported, withholding: committedWithholding(lines),
    activities: activities.map((a) => ({
      id: a.id, entityId: a.entityId, label: a.label, formType: a.formType,
      taxCharacter: a.taxCharacter, profit: a.profit, grossReceipts: a.grossReceipts,
      expenses: a.expenses, ssWages: a.ssWages, medicareWages: a.medicareWages, qbiAmount: a.qbiAmount,
      posted: lines.some((line) => line.committedActivityId === a.id),
    })),
    gains: gains.map((g) => ({
      id: g.id, description: g.description, proceeds: g.proceeds, basis: g.basis,
      date: g.date?.toISOString().slice(0, 10) ?? null, term: g.term,
      posted: lines.some((line) => line.committedCapitalGainId === g.id),
    })),
  };
  return { ...data, revision: createHash("sha256").update(JSON.stringify(data)).digest("hex") };
}

export async function forEdit(input: z.infer<typeof revision>, mode: "setup" | "file" | "edit" = "edit") {
  const data = await readInputs(input.year);
  if (input.revision !== undefined && input.revision !== data.revision) {
    throw new Conflict("Tax inputs changed. Refresh and review the latest totals.");
  }
  if (mode !== "setup" && !(mode === "file" && data.profile.returnFiledAt)) {
    check(data.profile.filingStatus && data.profile.residentState, "Complete year setup first.");
  }
  if (mode !== "file") check(!data.profile.returnFiledAt, "Clear the filed status before making corrections.");
  return data;
}

export function expensePayload(data: Awaited<ReturnType<typeof readInputs>>) {
  return {
    year: data.year, reviewedAt: data.profile.businessExpensesReviewedAt,
    activities: data.activities.filter(isBusiness), categories: data.categories,
    expenses: data.expenses.map((row) => ({
      ...row, amountLabel: row.amount.toLocaleString("en-US", { style: "currency", currency: "USD" }),
    })),
  };
}
