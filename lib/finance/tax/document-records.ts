import { sql } from "drizzle-orm";
import { getDb, getUserId } from "@/lib/finance/db";
import { prisma } from "@/lib/finance/prisma";
import { cents, check, type Fields, type Line, type WithholdingChange } from "./document-review";
import { taxDate } from "./year";

export type DocumentRow = {
  id: string;
  year: number;
  entityId: string | null;
  accountId: string | null;
  detectedYear: number | null;
  revision: number;
  status: string;
  fileName: string;
  formKind: string;
  payerName: string | null;
  error: string | null;
  createdAt: Date;
  withholdingChange: WithholdingChange[] | null;
};

const columns = sql`id, year, entity_id as "entityId", account_id as "accountId",
  detected_year as "detectedYear", revision, status, file_name as "fileName",
  form_kind as "formKind", payer_name as "payerName",
  case when revision = 0 and error is not null then 'Extraction failed. Retry or enter boxes manually.' else error end as error,
  created_at as "createdAt",
  withholding_change as "withholdingChange"`;

export async function documents(year: number) {
  return (await getDb().execute<DocumentRow>(sql`select ${columns} from finance.tax_documents
    where user_id = ${getUserId()} and year = ${year} order by created_at desc`)).rows;
}

export async function lockDocument(id: string, year: number) {
  const [doc] = (await getDb().execute<DocumentRow>(sql`select ${columns} from finance.tax_documents
    where user_id = ${getUserId()} and id = ${id} and year = ${year} for update`)).rows;
  check(doc, "Document not found for this year.");
  return doc;
}

export async function lockProfile(year: number) {
  await getDb().execute(sql`select id from finance.tax_year_profiles
    where user_id = ${getUserId()} and year = ${year} for update`);
  return prisma.taxYearProfile.findUnique({ where: { year } });
}

export async function verifyEntity(entityId: string, accountId?: string | null) {
  const entity = await prisma.entity.findUnique({ where: { id: entityId } });
  check(entity && ["individual", "disregarded"].includes(entity.taxClass),
    "Choose an individual or disregarded entity for this personal return.");
  if (accountId) {
    const account = await prisma.account.findUnique({ where: { id: accountId } });
    check(account && account.entityId === entityId && account.type === "brokerage",
      "This account does not belong to the selected filing entity.");
  }
  return entity;
}

export async function documentLines(year: number, documentId?: string) {
  return (await getDb().execute<Line & { documentId: string }>(sql`
    select l.id, l.document_id as "documentId", l.status, l.target, l.tax_character as "taxCharacter",
      l.entity_id as "entityId", l.label, l.amount::float8, l.ss_wages::float8 as "ssWages",
      l.medicare_wages::float8 as "medicareWages", l.proceeds::float8, l.basis::float8, l.term,
      to_char(l.date, 'YYYY-MM-DD') as date, l.source_box as "sourceBox",
      l.committed_activity_id as "committedActivityId", l.committed_capital_gain_id as "committedCapitalGainId"
    from finance.tax_document_lines l join finance.tax_documents d
      on d.id = l.document_id and d.user_id = l.user_id
    where d.user_id = ${getUserId()} and d.year = ${year}
      ${documentId ? sql`and d.id = ${documentId}` : sql``}
    order by l.created_at, l.id`)).rows;
}

export async function saveLine(doc: DocumentRow, fields: Fields, status: string,
  opts: { id?: string; sourceBox?: string } = {}) {
  const { id, sourceBox } = opts;
  const data = {
    documentId: doc.id, entityId: doc.entityId, status, target: fields.target,
    label: fields.label, taxCharacter: fields.taxCharacter, amount: fields.amount,
    proceeds: fields.proceeds, basis: fields.basis, term: fields.term,
    date: fields.date ? taxDate(fields.date) : null,
  };
  const line = id ? await prisma.taxDocumentLine.update({ where: { id }, data })
    : await prisma.taxDocumentLine.create({ data: { ...data, sourceBox: sourceBox || "Manual entry" } });
  await getDb().execute(sql`update finance.tax_document_lines set
    ss_wages = ${fields.ssWages}, medicare_wages = ${fields.medicareWages}
    where id = ${line.id} and user_id = ${getUserId()}`);
  return line.id;
}

export async function advance(doc: DocumentRow, status: string, error: string | null = null) {
  await getDb().execute(sql`update finance.tax_documents set status = ${status}, error = ${error},
    revision = revision + 1, updated_at = now() where id = ${doc.id} and user_id = ${getUserId()}`);
}

export function ensureCurrent(doc: DocumentRow, revision: number) {
  check(doc.revision === revision, "Document changed. Refresh and review it again.");
}

export function posted(line: Line) {
  return Boolean(line.status === "committed" || line.committedActivityId || line.committedCapitalGainId);
}

export function committedWithholding(lines: Line[]) {
  const totals: Record<string, number> = {};
  for (const line of lines) {
    if (line.target === "withholding" && line.status === "committed" && line.taxCharacter) {
      totals[line.taxCharacter] = (cents(totals[line.taxCharacter] ?? 0) + cents(line.amount!)) / 100;
    }
  }
  return totals;
}
