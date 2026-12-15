import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, getUserId } from "@/lib/finance/db";
import { prisma } from "@/lib/finance/prisma";
import { loadTaxPlanning } from "@/lib/finance/tax-estimator";
import { version } from "./document-commit";
import { advance, committedWithholding, documentLines, documents, ensureCurrent, lockDocument, posted, saveLine, verifyEntity } from "./document-records";
import { check, lineFields, validateLine, withholdingChanges } from "./document-review";

const edit = version.extend({
  lineId: z.string().min(1).optional(),
  status: z.enum(["pending", "accepted", "rejected"]).default("pending"),
  entityId: z.string().min(1).optional(),
  ...lineFields.partial().shape,
}).strict();

export async function reviewDocument(id: string, input: unknown, action: "add" | "edit" | "accept" | "reject" | "assign") {
  const body = edit.parse(input);
  let addedId: string | undefined;
  const doc = await lockDocument(id, body.year);
  ensureCurrent(doc, body.revision);
  const lines = await documentLines(doc.year, id);
  check(doc.status !== "committed" && !lines.some(posted), "Reopen posted documents before editing.");
  if (action === "reject") {
    await prisma.taxDocumentLine.updateMany({ where: { documentId: id }, data: { status: "rejected" } });
    await advance(doc, "rejected", doc.error);
    return;
  }
  if (action === "assign") {
    check(body.entityId, "Choose an entity.");
    await verifyEntity(body.entityId, doc.accountId);
    await getDb().execute(sql`update finance.tax_documents set entity_id = ${body.entityId}
      where user_id = ${getUserId()} and id = ${id}`);
    await prisma.taxDocumentLine.updateMany({ where: { documentId: id },
      data: { entityId: body.entityId, status: "pending" } });
    await advance(doc, "ready", doc.error);
    return;
  }
  check(doc.entityId && (!body.entityId || body.entityId === doc.entityId), "Assign the filing entity first.");
  const entity = await verifyEntity(doc.entityId, doc.accountId);
  const profile = await prisma.taxYearProfile.findUnique({ where: { year: doc.year } });
  if (action === "accept") {
    const pending = lines.filter((l) => l.status === "pending");
    check(pending.length, "No pending boxes.");
    for (const line of pending) validateLine(line, doc.year, profile, entity.taxClass);
    await prisma.taxDocumentLine.updateMany({ where: { documentId: id, status: "pending" }, data: { status: "accepted" } });
  } else {
    const line = lines.find((l) => l.id === body.lineId);
    check(action === "add" ? !body.lineId : line, "Line not found on this document.");
    if (body.status === "rejected") {
      check(line, "Select a line to reject.");
      await prisma.taxDocumentLine.update({ where: { id: line.id }, data: { status: "rejected" } });
    } else {
      const fields = lineFields.parse({
        amount: null, taxCharacter: null, ssWages: null, medicareWages: null, basis: null,
        proceeds: null, term: null, date: null, ...line, ...body,
      });
      if (body.status === "accepted") validateLine(fields, doc.year, profile, entity.taxClass);
      const savedId = await saveLine(doc, fields, body.status, { id: line?.id });
      if (!line) addedId = savedId;
    }
  }
  await advance(doc, "ready", doc.status === "failed" && !doc.detectedYear
    ? "Check all manually reviewed boxes against the original." : doc.error);
  if (addedId) return { lineId: addedId };
}

export async function filingReview(year: number, sources?: Awaited<ReturnType<typeof loadTaxPlanning>>) {
  const docs = await documents(year);
  const lines = await documentLines(year);
  const { yearProfile: profile, activities, gains, planning } = sources ?? await loadTaxPlanning(year);
  const entities = await prisma.entity.findMany({
    where: { taxClass: { in: ["individual", "disregarded"] } },
    select: { id: true, name: true, taxClass: true }, orderBy: { name: "asc" },
  });
  const brokerageAccounts = await prisma.account.findMany({
    where: { type: "brokerage", isActive: true }, select: { id: true, name: true, entityId: true },
  });
  const postedTotals = committedWithholding(lines);
  const checklist = [...planning.missingInputs];
  if (!entities.length) checklist.push("Add a personal filing entity.");
  for (const activity of activities) {
    if (lines.some((line) => line.committedActivityId === activity.id)) continue;
    if (activity.formType === "w2") checklist.push(`Verify W-2 wages and withholding for ${activity.label} against the original.`);
    if (activity.formType === "investments") checklist.push(`Compare ${activity.label} with the received 1099.`);
  }
  if (profile?.hasRental && !activities.some((a) => a.formType === "schedule_e")) checklist.push("Check rental income.");
  if (profile?.hasK1 && !activities.some((a) => a.formType === "k1")) checklist.push("Check K-1 income.");
  for (const doc of docs) {
    if (!["committed", "rejected"].includes(doc.status)) checklist.push(`Finish review: ${doc.payerName || doc.formKind}.`);
    if (doc.status === "committed" && doc.error) checklist.push(`${doc.payerName || doc.formKind}: ${doc.error}`);
    if (doc.status === "committed" && doc.formKind === "w2" &&
        !lines.some((l) => l.documentId === doc.id && l.status === "committed" && l.target === "withholding")) {
      checklist.push(`Verify ${doc.payerName || "W-2"} boxes 2, 17 and 19 against year withholding.`);
    }
  }
  for (const line of lines.filter(posted)) {
    if ((line.committedActivityId && !activities.some((a) => a.id === line.committedActivityId)) ||
      (line.committedCapitalGainId && !gains.some((g) => g.id === line.committedCapitalGainId))) {
      checklist.push(`Check missing posting: ${line.label}.`);
    }
  }
  for (const [code, total] of Object.entries(postedTotals)) {
    const current = code === "federal" ? profile?.withholdingFederalYtd :
      code === profile?.residentState ? profile.withholdingStateYtd :
      code === profile?.residentLocality ? profile.withholdingLocalYtd : null;
    if (current == null || Math.abs(total - current) > 0.005) checklist.push(`Reconcile ${code} withholding with year setup.`);
  }
  return {
    year, entities, brokerageAccounts, checklist,
    documents: docs.map(({ withholdingChange, ...doc }) => {
      const rows = lines.filter((l) => l.documentId === doc.id);
      return {
        ...doc, canReopen: Boolean(withholdingChange && !profile?.returnFiledAt),
        manual: doc.fileName === "Manual entry",
        withholding: withholdingChanges(rows, profile, postedTotals),
        lines: rows.map((l) => ({ ...l, amountLabel: l.amount == null ? null : `$${l.amount.toFixed(2)}` })),
      };
    }),
  };
}
