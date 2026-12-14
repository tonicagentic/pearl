import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, getUserId } from "../db";
import {
  isPaymentDate,
  possiblePayments,
  type PaidEstimate,
  type PaymentCandidate,
} from "./payment-match";

export const paymentYear = z.number().int().min(2018).max(new Date().getUTCFullYear() + 1);
export const paymentInput = z.object({
  year: paymentYear,
  date: z.string(),
  type: z.literal("estimated_payment"),
  jurisdiction: z.enum(["federal", "CA", "NY", "NYC", "CO"]),
  amount: z.number().positive().max(999999999).multipleOf(0.01),
  transactionId: z.string().min(1).optional(),
  matchId: z.string().min(1).optional(),
  confirmed: z.literal(true),
}).refine(row => isPaymentDate(row.date, row.year));

export async function paidEstimates(year: number) {
  const rows = await getDb().execute<PaidEstimate>(sql`
    select e.id, e.date::date::text as date, e.amount::float8 as amount,
      coalesce(e.jurisdiction, 'Unconfirmed jurisdiction') as jurisdiction, e.transaction_id as "transactionId",
      e.transaction_id is not null and (t.id is null or t.pending
        or t.amount <> -e.amount or t.type <> 'tax_payment'
        or t.date::date is distinct from e.bank_posted_on or a.currency is distinct from 'USD'
        or t.plaid_review_reason is not null) as changed
    from finance.tax_events e
    left join finance.transactions t on t.id = e.transaction_id and t.user_id = e.user_id
    left join finance.accounts a on a.id = t.account_id and a.user_id = t.user_id
    where e.user_id = ${getUserId()} and e.year = ${year} and e.type = 'estimated_payment'
    order by e.date desc, e.id`);
  return rows.rows;
}

export async function paymentLedger(year: number) {
  const payments = await paidEstimates(year);
  const candidates = await getDb().execute<PaymentCandidate>(sql`
    select t.id, t.date::date::text as date, (-t.amount)::float8 as amount,
      a.name as account, coalesce(t.memo, 'Tax payment') as memo
    from finance.transactions t join finance.accounts a on a.id = t.account_id and a.user_id = t.user_id
    where t.user_id = ${getUserId()} and not t.pending and t.type = 'tax_payment'
      and t.amount < 0 and t.plaid_review_reason is null and a.currency = 'USD'
      and t.date >= ${`${year}-01-01`}::date and t.date < ${`${year+1}-02-01`}::date
      and not exists (select 1 from finance.tax_events e where e.transaction_id = t.id and e.user_id = t.user_id)
    order by t.date desc, t.id`);
  return { payments, candidates: candidates.rows };
}

export class PaymentError extends Error {}

export async function lockPaymentYear(year: number) {
  const user = getUserId();
  await getDb().execute(sql`select pg_advisory_xact_lock(hashtext(${user}), ${year})`);
  const filed = await getDb().execute(sql`select id from finance.tax_year_profiles
    where user_id = ${user} and year = ${year} and return_filed_at is not null for update`);
  if (filed.rowCount) throw new PaymentError("Clear the filed status in Inputs before correcting this year.");
}

export async function recordEstimate(input: z.infer<typeof paymentInput>) {
  const db = getDb();
  const user = getUserId();
  // Serialize January decisions across both possible tax years.
  await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${user}, 15))`);
  await lockPaymentYear(input.year);
  let linkedId: string | null = null;
  if (input.transactionId) {
    // Validate the posting the user saw even on a retry of an existing match.
    const debit = await db.execute<{ linkedId: string | null }>(sql`
      select e.id as "linkedId" from finance.transactions t
      join finance.accounts a on a.id = t.account_id and a.user_id = t.user_id
      left join finance.tax_events e on e.transaction_id = t.id and e.user_id = t.user_id
      where t.id = ${input.transactionId} and t.user_id = ${user}
        and not t.pending and t.type = 'tax_payment' and t.amount = ${-input.amount}
        and t.date::date = ${input.date}::date and a.currency = 'USD'
        and t.plaid_review_reason is null
      for update of t`);
    if (!debit.rows.length) throw new PaymentError("This bank entry changed. Refresh before matching.");
    linkedId = debit.rows[0].linkedId;
  }
  const payments = await paidEstimates(input.year);
  if (linkedId) {
    const linked = payments.find(p => p.id === linkedId);
    if (linked && !linked.changed && linked.jurisdiction === input.jurisdiction &&
        (!input.matchId || input.matchId === linkedId)) return linkedId;
    throw new PaymentError("This bank entry changed or is already linked. Refresh before matching.");
  }
  const similar = possiblePayments(payments, input, input.jurisdiction);
  if (input.matchId) {
    const match = similar.find(p => p.id === input.matchId && !p.transactionId);
    if (!input.transactionId || !match) throw new PaymentError("Select an unlinked payment for this year and jurisdiction.");
    const updated = await db.execute(sql`update finance.tax_events
      set transaction_id = ${input.transactionId}, bank_posted_on = ${input.date}::date
      where user_id = ${user} and id = ${match.id} and transaction_id is null`);
    if (!updated.rowCount) throw new PaymentError("This payment changed. Refresh before matching.");
    return match.id;
  }
  if (similar.some(p => !p.transactionId || !input.transactionId)) {
    throw new PaymentError("A similar payment is already recorded. Match the existing entry instead.");
  }
  if (input.date.slice(5, 7) === "01") {
    const otherYear = input.year === Number(input.date.slice(0, 4)) ? input.year - 1 : input.year + 1;
    const overlap = possiblePayments(await paidEstimates(otherYear), input, input.jurisdiction);
    if (overlap.some(p => !p.transactionId || !input.transactionId)) {
      throw new PaymentError(`Check the similar January payment recorded for ${otherYear} before adding another.`);
    }
  }
  const id = crypto.randomUUID();
  await db.execute(sql`
    insert into finance.tax_events (id, user_id, year, date, type, jurisdiction, amount, transaction_id, bank_posted_on)
    values (${id}, ${user}, ${input.year}, ${input.date}::date, 'estimated_payment',
      ${input.jurisdiction}, ${input.amount}, ${input.transactionId ?? null},
      ${input.transactionId ? input.date : null}::date)`);
  return id;
}
