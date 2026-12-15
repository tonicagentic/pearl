import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, getUserId, withUserDb } from "@/lib/finance/db";
import { prisma } from "@/lib/finance/prisma";
import { canRunOptionalAi } from "@/lib/optional-ai";
import { extractTaxDocumentContent } from "./document-extract";
import { advance, documentLines, ensureCurrent, lockDocument, posted, saveLine, verifyEntity } from "./document-records";
import { check, formKind, lineFields, ReviewError, taxYear } from "./document-review";
import { storeTaxDocumentFile } from "./document-storage";

export const intake = z.object({
  year: taxYear,
  entityId: z.string().trim().min(1),
  accountId: z.string().nullable().optional(),
  payerName: z.string().trim().max(120).optional(),
  formKind: formKind.default("other"),
});

/** Legacy API only. Documents always require an explicit entity. */
export async function defaultFilingEntityId() {
  const entities = await prisma.entity.findMany({ where: { taxClass: "individual" } });
  check(entities.length === 1, "Choose a filing entity.");
  return entities[0]!.id;
}

export function uploadType(fileName: string, bytes: Buffer) {
  check(bytes.length > 0 && bytes.length <= 4_000_000, "Select a non-empty PDF or CSV up to 4 MB.");
  if (/\.pdf$/i.test(fileName) && bytes.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  if (/\.csv$/i.test(fileName) && !bytes.includes(0) && !bytes.includes("�")
    && /[,;\t]/.test(bytes.toString("utf8")) && !bytes.includes("%PDF-")) return "text/csv";
  throw new ReviewError("Select a PDF or UTF-8 CSV with the correct extension.");
}

export function documentKey(user: string, year: number, source: string | Buffer) {
  return createHash("sha256").update(JSON.stringify([user, year, typeof source])).update(source).digest("hex");
}

/** Run inside the short intake transaction. Extraction runs after it commits. */
export async function createTaxDocumentFromUpload(input: z.infer<typeof intake> & {
  file?: File; requestId?: string;
}, store = storeTaxDocumentFile) {
  const { year, entityId, formKind, accountId, payerName } = intake.parse(input);
  await verifyEntity(entityId, accountId);
  const { file } = input;
  if (file) check(file.size <= 4_000_000, "Choose a file up to 4 MB.");
  const bytes = file ? Buffer.from(await file.arrayBuffer()) : null;
  const contentType = bytes && file ? uploadType(file.name, bytes) : "manual";
  if (!file) check(payerName, "Enter the employer or payer name.");
  const id = documentKey(getUserId(), year, bytes ?? z.uuid().parse(input.requestId));
  await getDb().execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`);
  const existing = await prisma.taxDocument.findUnique({ where: { id } });
  if (existing) return { id, duplicate: true };
  const fileName = file?.name.slice(-180) || "Manual entry";
  let blobUrl = "";
  if (bytes) {
    try {
      ({ blobUrl } = await store({ year, documentId: id, fileName, contentType, bytes }));
    } catch {
      throw new ReviewError("Private file storage unavailable. Retry or enter boxes manually.");
    }
  }
  await getDb().execute(sql`insert into finance.tax_documents
    (id, user_id, year, entity_id, account_id, form_kind, payer_name, file_name, content_type, blob_url, status)
    values (${id}, ${getUserId()}, ${year}, ${entityId}, ${accountId ?? null}, ${formKind},
      ${payerName || null}, ${fileName}, ${contentType}, ${blobUrl}, ${bytes ? "uploaded" : "ready"})`);
  return { id, duplicate: false };
}

/** Do not hold the user's connection during a model call. A newer revision wins. */
export async function runTaxDocumentExtract(userId: string, id: string, year: number, revision: number,
  replaceDraft = false, extract = extractTaxDocumentContent) {
  const allowed = await canRunOptionalAi(userId);
  const source = await withUserDb(userId, async () => {
    const doc = await lockDocument(id, year);
    ensureCurrent(doc, revision);
    const lines = await documentLines(year, id);
    check(doc.status !== "committed" && !lines.some(posted), "Posted documents cannot be re-extracted.");
    check(!lines.length || replaceDraft, "Confirm replacement of the current draft.");
    const stored = await prisma.taxDocument.findUnique({ where: { id } });
    check(stored?.blobUrl, "Manual entries have no file to extract.");
    if (!allowed) {
      // Upload already committed. Never replace a reviewed draft or its warnings
      // just because a retry cannot run.
      const message = "AI extraction is unavailable. Enter boxes manually or retry later.";
      if (doc.status !== "uploaded") throw new ReviewError(message);
      await advance(doc, "ready", message);
      return null;
    }
    await advance(doc, "extracting");
    return stored;
  });
  if (!source) return;
  const result = await extract(source).catch(() => null);
  await withUserDb(userId, async () => {
    const doc = await lockDocument(id, year);
    if (doc.revision !== revision + 1 || doc.status !== "extracting") return;
    const detected = result?.detectedYear ?? doc.detectedYear;
    const mismatch = detected != null && detected !== year;
    const yearWarning = `File shows ${detected}. Reject this draft and upload under that year.`;
    if (result?.detectedYear != null) {
      await getDb().execute(sql`update finance.tax_documents set detected_year = ${detected}
        where id = ${id} and user_id = ${userId}`);
    }
    const rows = result?.lines.map((line) => lineFields.safeParse(line));
    if (!result || !rows?.length || rows.length > 100 || rows.some((row) => !row.success)) {
      await advance(doc, "failed", mismatch ? yearWarning : "No reliable extraction. Retry or enter the boxes manually. Existing lines were kept.");
      return;
    }
    await prisma.taxDocumentLine.deleteMany({ where: { documentId: id } });
    for (const [index, row] of rows.entries()) {
      if (row.success) await saveLine(doc, row.data, "pending", { sourceBox: result.lines[index]!.sourceBox.slice(0, 100) });
    }
    await getDb().execute(sql`update finance.tax_documents set
      form_kind = ${result.formKind}, payer_name = ${result.payerName.slice(0, 120) || doc.payerName}
      where id = ${id} and user_id = ${userId}`);
    await advance(doc, "ready", mismatch ? yearWarning
      : result.needsReview ? "Check for missing or unsupported boxes, adjustments and multiple payers."
      : !result.detectedYear ? "No printed year found. Verify the year before posting." : null);
  });
}
