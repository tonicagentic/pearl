import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb, getUserId } from "./db";
import { prisma } from "./prisma";
import { transactionRevision } from "./transactions";
import { financeTarget, type FinanceChange, type FinanceWrite } from "./manual-change";
import * as ledger from "./api-v1-ledger";
import * as classify from "./api-v1-classify";
import * as lifestyle from "./api-v1-lifestyle";
import { createHealthPlanRecord, updateHealthPlanRecord } from "./api-v1-plan";
import { createMoneyGoal, patchMoneyGoal } from "./money-goals";
import { upsertFuturePlanRecord } from "./future";
import { revalidateFinanceSpend } from "./spend-cache";
import { lockPaymentYear, paymentInput, recordEstimate } from "./tax/payment-ledger";
import { sumMoney } from "./report-policy";
import { reviewDocument } from "./tax/document-service";

export class FinanceConflict extends Error {
  constructor(message = "This financial record changed. Review the saved and local versions before trying again.") {
    super(message);
  }
}

// Only these constant table names are interpolated. A row's PostgreSQL
// revision changes on every write, including writes from other clients.
const tables = {
  group: "category_groups", category: "categories", bill: "bills", contact: "contacts",
  merchant: "merchants", rule: "bank_rules", entity: "entities", goal: "money_goals",
  future: "future_plans", home: "homes", line: "home_lines", vehicle: "vehicles",
  health: "health_plans", profile: "tax_profiles", payment: "tax_events",
} as const;
type Kind = keyof typeof tables;
type Version = { id: string; version: string };

async function revisions(kind: Kind, lock: boolean, id?: string) {
  const rows = await getDb().execute<Version>(sql`
    select id, xmin::text as version from finance.${sql.identifier(tables[kind])}
    where user_id = ${getUserId()}
    ${id ? sql`and id = ${id}` : sql``}
    ${kind === "future" ? sql`and slug = 'default'` : sql``}
    ${kind === "payment" ? sql`and type = 'estimated_payment'` : sql``}
    order by id ${lock ? sql`for update` : sql``}`);
  return rows.rows;
}

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const singleton = (kind: string) => kind === "future" || kind === "profile";

export async function financeVersions() {
  const versions: Record<string, string> = {};
  for (const kind of Object.keys(tables) as Kind[]) {
    const rows = await revisions(kind, false);
    if (singleton(kind)) versions[`${kind}:default`] = rows[0]?.version ?? "missing";
    if (kind === "rule") versions["rules:all"] = digest(rows);
    for (const row of rows) versions[`${kind}:${row.id}`] = row.version;
  }
  return versions;
}

// Detect deletions as well as updates that move a transaction across a page
// boundary. Unchanged books need no second download on every foreground.
export async function historyRevision() {
  const rows = await getDb().execute<{ stamp: string }>(sql`
    select md5(coalesce(string_agg(id || ':' || xmin::text, ',' order by id),'')) as stamp
    from finance.transactions where user_id = ${getUserId()}`);
  return rows.rows[0].stamp;
}

async function version(kind: string, id: string): Promise<string> {
  if (kind === "form") {
    const result = await getDb().execute<{ revision: number }>(sql`
      select revision from finance.tax_documents where user_id = ${getUserId()} and id = ${id} for update`);
    if (!result.rows.length) throw new FinanceConflict();
    return String(result.rows[0].revision);
  }
  if (kind === "transaction") {
    await getDb().execute(sql`select id from finance.transactions where user_id = ${getUserId()} and id = ${id} for update`);
    const row = await prisma.transaction.findUnique({ where: { id } });
    if (!row) throw new FinanceConflict();
    return transactionRevision(row);
  }
  if (kind === "rules") return digest(await revisions("rule", true));
  if (!Object.hasOwn(tables, kind)) throw new Error("Invalid record type");
  const [row] = await revisions(kind as Kind, true, singleton(kind) ? undefined : id);
  if (!row && !singleton(kind)) throw new FinanceConflict();
  return row?.version ?? "missing";
}

async function correctEntry(change: Extract<FinanceChange, { op: "transaction.delete" | "transaction.correct" }>) {
  const { id } = change;
  const t = await prisma.transaction.findUniqueOrThrow({ where: { id } });
  if (t.plaidTxnId || t.pending || t.plaidReviewReason || t.transferPairId || t.counterpartyAccountId || t.reconciledAt ||
    !["income", "expense"].includes(t.type)) {
    throw new FinanceConflict("Only unreviewed manual expenses and income can be corrected.");
  }
  await getDb().execute(sql`select id from finance.accounts where user_id = ${getUserId()} and id = ${t.accountId} for update`);
  const account = await prisma.account.findUniqueOrThrow({ where: { id: t.accountId } });
  const dates = [t.date];
  if (change.op === "transaction.correct") dates.push(new Date(change.data.date));
  const protectedEntry = await getDb().execute(sql`
    select 1 from finance.account_statements where user_id = ${getUserId()} and account_id = ${account.id}
      and closed_at is not null and (${sql.join(dates.map(d =>
        sql`${d.toISOString().slice(0, 10)}::date between (data->>'start')::date and (data->>'end')::date`), sql` or `)})
    union all select 1 from finance.tax_events where user_id = ${getUserId()} and transaction_id = ${id}`);
  if (!account.isActive || protectedEntry.rowCount) throw new FinanceConflict("Check the linked statement, account or tax record first.");
  let amount = 0;
  if (change.op === "transaction.delete") await prisma.transaction.delete({ where: { id } });
  else {
    const input = change.data;
    amount = (input.type === "income" ? 1 : -1) * Math.abs(input.amount);
    await prisma.transaction.update({ where: { id }, data: {
      date: dates[1], type: input.type, amount, memo: input.memo?.trim() || null,
    } });
  }
  if (account.source !== "plaid") {
    const direction = ["credit", "loan"].includes(account.type) ? -1 : 1;
    await prisma.account.update({ where: { id: account.id }, data: {
      balance: sumMoney([account.balance, direction * amount, -direction * t.amount]), balanceAsOf: new Date(),
    } });
  }
  revalidateFinanceSpend(getUserId(), dates);
}

async function apply(change: FinanceChange): Promise<string> {
  const { id } = change;
  // Foreign-key existence alone does not establish ownership. Resolve every
  // referenced record in the caller's RLS scope before mutating the book.
  const links = {
    accountId: "accounts", counterpartyAccountId: "accounts", groupId: "category_groups",
    categoryId: "categories", defaultCategoryId: "categories", contactId: "contacts",
    defaultContactId: "contacts", merchantId: "merchants", billId: "bills", ownerId: "entities", homeId: "homes",
  };
  for (const [field, table] of Object.entries(links)) {
    const ref = (change.data as Record<string, unknown>)[field];
    if (!ref) continue;
    const found = await getDb().execute(sql`select id from finance.${sql.identifier(table)}
      where id = ${ref} and user_id = ${getUserId()} for key share`);
    if (!found.rowCount) throw new FinanceConflict("A linked financial record is no longer available.");
  }
  switch (change.op) {
    case "transaction.create": return (await ledger.createManualTransaction(change.data)).id;
    case "transaction.patch": await ledger.patchTransaction(id, change.data); break;
    case "transaction.correct":
    case "transaction.delete": await correctEntry(change); break;
    case "category.create": return (await ledger.createCategoryRecord(change.data)).id;
    case "category.patch": await ledger.patchCategoryRecord(id, change.data); break;
    case "group.create": return (await ledger.createCategoryGroupRecord(change.data)).id;
    case "group.patch": await ledger.patchCategoryGroupRecord(id, change.data); break;
    case "bill.create": return (await ledger.createBillRecord(change.data)).id;
    case "bill.patch": await ledger.patchBillRecord(id, change.data); break;
    case "contact.create": return (await classify.createContact(change.data)).id;
    case "contact.patch": await classify.patchContact(id, change.data); break;
    case "contact.delete": await classify.deleteContact(id); break;
    case "merchant.create": return (await classify.createMerchant(change.data)).id;
    case "merchant.patch": await classify.patchMerchant(id, change.data); break;
    case "merchant.delete": await classify.deleteMerchant(id); break;
    case "rule.create": return (await classify.createBankRule(change.data)).id;
    case "rule.patch": await classify.patchBankRule(id, change.data); break;
    case "rule.delete": await classify.deleteBankRule(id); break;
    case "rules.reorder": {
      const ids = change.data.orderedIds;
      const rows = await revisions("rule", true);
      if (new Set(ids).size !== rows.length || rows.length !== ids.length ||
          rows.some(row => !ids.includes(row.id))) throw new FinanceConflict();
      await classify.reorderBankRules(ids);
      break;
    }
    case "entity.create": return (await ledger.createEntityRecord(change.data)).id;
    case "entity.patch": await ledger.patchEntityRecord(id, change.data); break;
    case "goal.create": return (await createMoneyGoal(change.data)).id;
    case "goal.patch": await patchMoneyGoal(id, change.data); break;
    case "future.patch": await upsertFuturePlanRecord(change.data); break;
    case "home.create": return (await lifestyle.createHomeRecord(change.data))!.id;
    case "home.patch": await lifestyle.updateHomeRecord(id, change.data); break;
    case "line.patch": await lifestyle.updateHomeLineRecord(change.data.homeId, id, change.data); break;
    case "vehicle.create": return (await lifestyle.createVehicleRecord(change.data))!.id;
    case "vehicle.patch": await lifestyle.updateVehicleRecord(id, change.data); break;
    case "health.create": return (await createHealthPlanRecord(change.data)).id;
    case "health.patch": await updateHealthPlanRecord(id, change.data); break;
    case "form.create": {
      const { createTaxDocumentFromUpload } = await import("./tax/document-ingest");
      return (await createTaxDocumentFromUpload(change.data)).id;
    }
    case "form.edit": {
      const { year, entityId, lineId, fields, status, action } = change.data;
      const saved = await reviewDocument(id, {
        ...fields, year, revision: Number(await version("form", id)), entityId, status,
        lineId: action === "edit" ? lineId : undefined,
      }, action);
      return saved?.lineId ?? id;
    }
    case "payment.create": return recordEstimate(paymentInput.parse({ ...change.data, type: "estimated_payment" }));
    case "payment.delete": {
      await lockPaymentYear(change.data.year);
      const deleted = await prisma.taxEvent.deleteMany({ where: {
        id, year: change.data.year, type: "estimated_payment", transactionId: null,
      } });
      if (deleted.count !== 1) throw new FinanceConflict();
      break;
    }
    case "tax.edit":
    case "profile.patch": throw new Error("Expected the tax input handler");
  }
  return id;
}

type Receipt = { fingerprint: string; entity: string; record_id: string; version: string };
async function receipt(mutationId: string) {
  const result = await getDb().execute<Receipt>(sql`
    select fingerprint, entity, record_id, version from finance.offline_receipts
    where user_id = ${getUserId()} and mutation_id = ${mutationId}`);
  return result.rows[0];
}

type TaxChange = Extract<FinanceChange, { op: "tax.edit" | "profile.patch" }>;
export async function commitFinanceWrite(
  input: FinanceWrite,
  tax: (change: TaxChange, expected: string) => Promise<Version>,
) {
  const { mutationId, change, previous } = input;
  const user = getUserId();
  // Serialize duplicate concurrent deliveries *before* checking the receipt.
  await getDb().execute(sql`select pg_advisory_xact_lock(hashtextextended(${user}, 1717))`);
  const fingerprint = digest(input);
  const saved = await receipt(mutationId);
  if (saved) {
    if (saved.fingerprint !== fingerprint) throw new FinanceConflict("This edit identifier was already used.");
    return { id: saved.record_id, version: saved.version };
  }
  const { kind, id } = financeTarget(change);
  let expected = input.version;
  if (previous) {
    const prior = await receipt(previous);
    if (!prior || prior.entity !== `${kind}:${id}`) throw new FinanceConflict("Sync the previous edit first.");
    expected = prior.version;
  }
  if (!change.op.endsWith(".create") || kind === "rules") {
    if (!expected || (kind !== "tax" && expected !== await version(kind, id))) throw new FinanceConflict();
  }
  const result = change.op === "tax.edit" || change.op === "profile.patch"
    ? await tax(change, expected!)
    : { id: await apply(change), version: "" };
  if (change.op.endsWith(".delete") && kind !== "rules") result.version = "deleted";
  else if (kind !== "tax") result.version = await version(kind, change.op === "form.edit" ? id : result.id);
  const entity = `${kind}:${kind === "tax" || kind === "rules" || change.op === "form.edit" ? id : result.id}`;
  await getDb().execute(sql`insert into finance.offline_receipts
    (user_id,mutation_id,fingerprint,entity,record_id,version)
    values (${user},${mutationId},${fingerprint},${entity},${result.id},${result.version})`);
  return result;
}
