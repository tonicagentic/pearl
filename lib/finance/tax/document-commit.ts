import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, getUserId } from "@/lib/finance/db";
import { prisma } from "@/lib/finance/prisma";
import { advance, committedWithholding, documentLines, ensureCurrent, lockDocument, lockProfile, verifyEntity } from "./document-records";
import { check, postingAmount, taxYear, validateBatch, withholdingChanges, type Line, type WithholdingChange } from "./document-review";
import { taxDate } from "./year";

export const version = z.object({ year: taxYear, revision: z.number().int().nonnegative() });
const confirmation = version.extend({
  entityId: z.string().min(1),
  withholding: z.array(z.object({ code: z.string(), before: z.number(), after: z.number() })).default([]),
  confirmSeparateIncome: z.boolean().default(false),
});

function sourceLabel(line: Line, payer: string | null) {
  const label = line.label!;
  return !payer || label.toLowerCase().includes(payer.toLowerCase()) ? label : `${payer} · ${label}`;
}

function activityData(line: Line, accepted: Line[], payer: string | null) {
  const wages = line.taxCharacter === "w2_wages";
  const business = line.taxCharacter === "schedule_c";
  return {
    entityId: line.entityId!, taxCharacter: line.taxCharacter!,
    formType: wages ? "w2" : business ? "schedule_c" : "investments",
    label: sourceLabel(line, payer), profit: postingAmount(line, accepted)!,
    ssWages: wages ? line.ssWages : null, medicareWages: wages ? line.medicareWages : null,
    grossReceipts: business ? line.amount : null,
  };
}

async function applyWithholding(year: number, changes: WithholdingChange[], undo = false) {
  for (const item of changes) {
    const total = undo ? item.before : item.after;
    const data = item.code === "federal" ? { withholdingFederalYtd: total }
      : item.code === "NYC" ? { withholdingLocalYtd: total }
      : { withholdingStateYtd: total, withholdingCaYtd: total };
    await prisma.taxYearProfile.update({ where: { year }, data });
  }
}

export async function commitDocument(id: string, body: unknown) {
  const { year, entityId, revision, withholding, confirmSeparateIncome } = confirmation.parse(body);
  const doc = await lockDocument(id, year);
  check(entityId === doc.entityId, "Confirm the document entity.");
  if (doc.status === "committed") return { committed: 0 };
  ensureCurrent(doc, revision);
  check(doc.status === "ready" && (doc.detectedYear == null || doc.detectedYear === year),
    "Confirm the document year and finish review.");
  const entity = await verifyEntity(entityId, doc.accountId);
  const profile = await lockProfile(year);
  check(profile?.filingStatus && profile.residentState, `Complete ${year} year setup first.`);
  check(!profile.returnFiledAt, "Clear the filed status before making corrections.");
  const lines = await documentLines(year);
  const accepted = validateBatch(lines.filter((line) => line.documentId === id), year, entityId, entity.taxClass, profile);
  if (doc.formKind === "w2") check(entity.taxClass === "individual", "Choose an individual for this W-2.");
  const changes = withholdingChanges(accepted, profile, committedWithholding(lines));
  check(JSON.stringify(changes) === JSON.stringify(withholding),
    "Year withholding changed or was not confirmed. Refresh and compare totals before posting.");
  // Ask about other entries of this kind even if the amount differs (for example,
  // a projected salary and the same employer's final W-2). Never silently merge.
  const existing = await prisma.taxActivity.findMany({ where: { year, entityId } });
  const gains = await prisma.taxCapitalGain.findMany({ where: { year } });
  const sales = await prisma.taxEvent.count({ where: { year, type: "security_sale" } });
  const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  let similar = false;
  for (const line of accepted) {
    if (line.target === "capital_gain") {
      const label = normalize(sourceLabel(line, doc.payerName));
      check(!gains.some((g) => g.term === line.term && normalize(g.description) === label &&
        g.proceeds === line.proceeds && g.basis === line.basis),
      "This sale is already posted. Correct its source or distinguish the sale label.");
      similar ||= gains.length + sales > 0 || existing.some((a) => ["stcg", "ltcg"].includes(a.taxCharacter));
    } else if (line.target === "activity") {
      const activity = activityData(line, accepted, doc.payerName);
      const matches = existing.filter((a) => a.taxCharacter === activity.taxCharacter ||
        (!a.taxCharacter && a.formType === activity.formType));
      check(!matches.some((a) => normalize(a.label) === normalize(activity.label)),
        "This income source is already posted. Correct the existing entry or use a distinct source label.");
      similar ||= matches.length > 0;
    }
  }
  if (similar && !confirmSeparateIncome) return { committed: 0, confirmSeparateIncome: true };

  for (const line of accepted) {
    const notes = `Tax document ${id} · ${line.sourceBox || line.id}`;
    let committedActivityId = null;
    let committedCapitalGainId = null;
    if (line.target === "capital_gain") {
      const gain = await prisma.taxCapitalGain.create({ data: {
        year, notes, description: sourceLabel(line, doc.payerName), proceeds: line.proceeds!, basis: line.basis!,
        term: line.term!, date: line.date ? taxDate(line.date) : null,
      } });
      committedCapitalGainId = gain.id;
    } else if (line.target === "activity") {
      const activity = await prisma.taxActivity.create({ data: { year, notes, ...activityData(line, accepted, doc.payerName) } });
      committedActivityId = activity.id;
    }
    await prisma.taxDocumentLine.update({ where: { id: line.id }, data: {
      status: "committed", committedActivityId, committedCapitalGainId,
    } });
  }
  await applyWithholding(year, changes);
  if (accepted.some((line) => line.taxCharacter === "schedule_c")) {
    await prisma.taxYearProfile.update({ where: { year }, data: { businessExpensesReviewedAt: null } });
  }
  await getDb().execute(sql`update finance.tax_documents set withholding_change = ${JSON.stringify(changes)}::jsonb
    where id = ${id} and user_id = ${getUserId()}`);
  await advance(doc, "committed", doc.error);
  return { committed: accepted.length };
}

/** Only undo our own unchanged postings. Never cascade-delete manual expenses or
 * overwrite a subsequent year setup edit or another document's withholding. */
export async function reopenDocument(id: string, body: unknown) {
  const { year, revision } = version.parse(body);
  const doc = await lockDocument(id, year);
  ensureCurrent(doc, revision);
  check(doc.status === "committed" && doc.withholdingChange, "Only new document imports can be reopened.");
  const profile = await lockProfile(year);
  check(profile && !profile.returnFiledAt, "Check filed status before correcting a posted document.");
  const lines = await documentLines(year);
  const committed = lines.filter((l) => l.documentId === id && l.status === "committed");
  const current = withholdingChanges(committed.map((line) => ({ ...line, status: "accepted" })), profile,
    committedWithholding(lines.filter((l) => l.documentId !== id)));
  check(current.every(({ code, before, after }) => doc.withholdingChange!.some((change) =>
    change.code === code && change.after === before && before === after)),
    "Withholding changed. Review newer documents and year totals first.");
  for (const line of committed) {
    const notes = `Tax document ${id} · ${line.sourceBox || line.id}`;
    if (line.committedActivityId) {
      const data = activityData(line, committed, doc.payerName);
      const result = await getDb().execute(sql`delete from finance.tax_activities a where
        a.id = ${line.committedActivityId} and a.user_id = ${getUserId()} and a.year = ${year}
        and a.entity_id = ${data.entityId} and a.tax_character = ${data.taxCharacter} and a.form_type = ${data.formType}
        and a.profit = ${data.profit} and a.notes = ${notes} and a.label = ${data.label}
        and a.ss_wages is not distinct from ${data.ssWages} and a.medicare_wages is not distinct from ${data.medicareWages}
        and a.gross_receipts is not distinct from ${data.grossReceipts} and a.expenses is null and a.qbi_amount is null
        and not exists (select 1 from finance.tax_business_expenses e where e.activity_id = a.id)`);
      check(result.rowCount === 1, "Income or deductions changed after posting. Review them before reopening.");
    } else if (line.committedCapitalGainId) {
      const result = await getDb().execute(sql`delete from finance.tax_capital_gains where
        id = ${line.committedCapitalGainId} and user_id = ${getUserId()} and year = ${year}
        and proceeds = ${line.proceeds} and basis = ${line.basis} and term = ${line.term} and notes = ${notes}
        and description = ${sourceLabel(line, doc.payerName)} and date::date is not distinct from ${line.date}::date`);
      check(result.rowCount === 1, "Sale changed after posting. Review it before reopening.");
    } else check(line.target === "withholding", "Missing original posting.");
    await prisma.taxDocumentLine.update({ where: { id: line.id }, data: {
      status: "pending", committedActivityId: null, committedCapitalGainId: null,
    } });
  }
  await applyWithholding(year, doc.withholdingChange, true);
  if (committed.some((line) => line.taxCharacter === "schedule_c")) {
    await prisma.taxYearProfile.update({ where: { year }, data: { businessExpensesReviewedAt: null } });
  }
  await advance(doc, "ready", doc.error);
}
