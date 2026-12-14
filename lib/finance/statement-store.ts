import { sql, type SQL } from "drizzle-orm";
import { getDb, getUserId } from "./db";
import {
  addStatementMatch,
  evaluateStatement,
  previewStatementCsv,
  StatementError,
} from "./statement-reconciliation";
import type {
  PostedLine,
  StatementAction,
  StatementData,
  StatementDetail,
  StatementSnapshot,
  StatementSummary,
  StatementTerms,
} from "./statement-types";

type Account = { id: string; liability: boolean; currency: string };
type Stored = { id: string; revision: number; data: StatementData; closedAt: string | null };

export async function statementAccount(id: string, lock = false) {
  // Serialise statement writers by account, including the overlap check on creation.
  const [account] = (await getDb().execute<Account>(sql`
    select id, type in ('credit', 'loan') as liability, currency
    from finance.accounts where user_id = ${getUserId()} and id = ${id}
    ${lock ? sql`for update` : sql``}
  `)).rows;
  if (!account) throw new StatementError("Account not found.", 404);
  return account;
}

// The ledger stores calendar dates as timestamps without time zone. Bound the
// indexed column, not a date cast of it, through midnight after the printed end.
function periodSql(accountId: string, start: SQL, end: SQL) {
  return sql`t.user_id = ${getUserId()} and t.account_id = ${accountId} and not t.pending
    and t.date >= (${start})::date and t.date < (${end})::date + 1`;
}
const postedJson = sql`jsonb_build_object(
  'id', t.id, 'date', to_char(t.date, 'YYYY-MM-DD'),
  'cents', (t.amount * 100)::bigint, 'memo', coalesce(t.plaid_bank_memo, t.memo, '')
)`;

// Includes held relink overlaps which are deliberately absent from the register.
// Even offsetting or zero-value conflicts require a separate bank review.
function bankExceptions(accountId: string, start: SQL, end: SQL) {
  return sql`(
    exists (select 1 from finance.transactions t
      where ${periodSql(accountId, start, end)} and t.plaid_review_reason is not null)
    or exists (select 1 from finance.plaid_import_conflicts c
      where c.user_id = ${getUserId()} and c.account_id = ${accountId}
      and c.facts->>'date' between ${start} and ${end}
      and not coalesce((c.facts->>'pending')::boolean, false))
  )`;
}

export async function listStatements(account: Account) {
  // A correction can net to zero. Compare identities and line evidence, not sums
  // or updated_at (which also changes on categorization and daily review).
  const { rows } = await getDb().execute<StatementSummary>(sql`
    select s.id, s.revision, s.closed_at as "closedAt",
      s.data->>'start' as start, s.data->>'end' as "end",
      s.data->'openingCents' as "openingCents", s.data->'endingCents' as "endingCents",
      s.data->'lineCount' as "lineCount",
      case when s.closed_at is null then false else (
        (s.data->>'liability')::boolean <> ${account.liability}
        or s.data->>'currency' <> ${account.currency}
        or ${bankExceptions(account.id, sql`s.data->>'start'`, sql`s.data->>'end'`)}
        or (select jsonb_object_agg(t.id, ${postedJson}) from finance.transactions t
          where ${periodSql(account.id, sql`s.data->>'start'`, sql`s.data->>'end'`)})
          is distinct from (select jsonb_object_agg(m->>'id', m - 'csvIndex')
            from jsonb_array_elements(s.data->'matches') m)
      ) end as changed
    from finance.account_statements s
    where s.user_id = ${getUserId()} and s.account_id = ${account.id}
    order by s.closed_at is null desc, s.data->>'end' desc, s.updated_at desc
  `);
  return { statements: rows, currency: account.currency, liability: account.liability };
}

async function readStatement(account: Account, id: string) {
  const [statement] = (await getDb().execute<Stored>(sql`
    select id, revision, data, closed_at as "closedAt" from finance.account_statements
    where user_id = ${getUserId()} and account_id = ${account.id} and id = ${id}
  `)).rows;
  if (!statement) throw new StatementError("Statement not found.", 404);
  return statement;
}

async function postedLines(account: Account, terms: StatementTerms, lock = false) {
  const { rows } = await getDb().execute<{ line: PostedLine }>(sql`
    select ${postedJson} as line from finance.transactions t
    where ${periodSql(account.id, sql`${terms.start}`, sql`${terms.end}`)}
    order by t.date, t.id ${lock ? sql`for share` : sql``}
  `);
  return rows.map((r) => r.line);
}

async function evaluate(account: Account, data: StatementData, posted: PostedLine[]) {
  const result = evaluateStatement(data, posted);
  if (data.currency !== account.currency || data.liability !== account.liability) {
    result.exceptions.push("The account currency or type changed. Recheck statement details.");
  }
  const [bank] = (await getDb().execute<{ unresolved: boolean }>(sql`
    select ${bankExceptions(account.id, sql`${data.start}`, sql`${data.end}`)} as unresolved
  `)).rows;
  if (bank.unresolved) result.exceptions.push("Resolve flagged bank activity for this period in Connected banks.");
  return result;
}

export async function statementDetail(account: Account, id: string): Promise<StatementDetail> {
  const { data, revision, closedAt } = await readStatement(account, id);
  const posted = await postedLines(account, data);
  const result = await evaluate(account, data, posted);
  const { rows } = await getDb().execute<{ data: StatementData; revision: number; closedAt: string }>(sql`
    select data, revision, closed_at as "closedAt" from finance.statement_snapshots
    where user_id = ${getUserId()} and statement_id = ${id} and revision < ${revision}
    order by revision desc
  `);
  const history: StatementSnapshot[] = rows.map(({ data, ...meta }) => ({ ...data, ...meta }));
  return {
    id, revision, closedAt, ...data, ...result, posted, history,
    changed: Boolean(closedAt && result.exceptions.length),
  };
}

async function checkPeriod(account: Account, terms: StatementTerms, exceptId: string | null) {
  const { rows } = await getDb().execute(sql`
    select 1 from finance.account_statements
    where user_id = ${getUserId()} and account_id = ${account.id}
      and id is distinct from ${exceptId}
      and data->>'start' <= ${terms.end} and data->>'end' >= ${terms.start}
    limit 1
  `);
  if (rows.length) throw new StatementError("This period overlaps another statement. Resume or reopen it instead.", 409);
}

export async function changeStatement(accountId: string, action: StatementAction) {
  const account = await statementAccount(accountId, true);
  const settings = { liability: account.liability, currency: account.currency };
  const db = getDb();
  const userId = getUserId();
  if (action.action === "create") {
    await checkPeriod(account, action.terms, null);
    const data: StatementData = {
      ...settings, ...action.terms, matches: [],
      csv: action.csv ? previewStatementCsv(action.csv, action.terms) : null,
    };
    const [created] = (await db.execute<{ id: string }>(sql`
      insert into finance.account_statements (user_id, account_id, data)
      values (${userId}, ${accountId}, ${JSON.stringify(data)}::jsonb) returning id
    `)).rows;
    return { id: created.id };
  }

  const { id, revision } = action;
  const stored = await readStatement(account, id);
  if (stored.revision !== revision) throw new StatementError("Statement changed. Refresh before continuing.", 409);
  if (Boolean(stored.closedAt) !== (action.action === "reopen")) {
    throw new StatementError(stored.closedAt ? "Reopen this statement before editing." : "Already a draft.", 409);
  }
  let data = stored.data;
  switch (action.action) {
    case "edit": {
      await checkPeriod(account, action.terms, id);
      const csv = action.csv === undefined ? data.csv :
        action.csv ? previewStatementCsv(action.csv, action.terms) : null;
      if (csv?.some((r) => r.date < action.terms.start || r.date > action.terms.end)) {
        throw new StatementError("The attached CSV falls outside this period. Replace it or remove it.");
      }
      const reset = action.csv !== undefined || data.start !== action.terms.start ||
        data.end !== action.terms.end || data.currency !== settings.currency || data.liability !== settings.liability;
      data = { ...settings, ...action.terms, csv, matches: reset ? [] : data.matches };
      break;
    }
    case "match":
      data.matches = addStatementMatch(data, await postedLines(account, data), action.line, action.csvIndex);
      break;
    case "unmatch":
      data.matches = data.matches.filter((m) => m.id !== action.transactionId);
      break;
    case "close": {
      const result = await evaluate(account, data, await postedLines(account, data, true));
      if (result.exceptions.length) throw new StatementError(result.exceptions.join(" "), 409);
      break;
    }
    case "reopen":
      // Keep prior selections for comparison. Changed/missing rows are exceptions,
      // not silently dropped, and the previous closed version remains immutable.
      break;
  }

  const closing = action.action === "close";
  await db.execute(sql`
    update finance.account_statements
    set revision = revision + 1, updated_at = now(), data = ${JSON.stringify(data)}::jsonb,
        closed_at = case when ${closing} then now() else null end
    where user_id = ${userId} and account_id = ${accountId} and id = ${id}
  `);
  if (closing) {
    await db.execute(sql`
      insert into finance.statement_snapshots (user_id, statement_id, revision, data, closed_at)
      select user_id, id, revision, data, closed_at from finance.account_statements
      where user_id = ${userId} and account_id = ${accountId} and id = ${id}
    `);
  }
  return { id };
}
