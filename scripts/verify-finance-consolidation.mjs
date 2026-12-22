import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { mainRuntimeUrl } from "../lib/db/runtime-url.mjs";
import { databaseTarget, financeMigrations, financeOwnerUrl } from "./migrate-finance.mjs";

// Only run on trusted, direct owner connections. Never log connection strings,
// per-user results, SQL errors, or differences containing financial evidence.
function requireCheck(ok, message) {
  if (!ok) throw new CheckFailed(message);
}
class CheckFailed extends Error {}

export async function inventory(db) {
  const { rows: history } = await db.query(
    "SELECT version, name, checksum FROM finance.schema_migrations ORDER BY version",
  );
  const files = financeMigrations();
  requireCheck(history.length && history.every((row, i) =>
    row.version === files[i]?.version && row.name === files[i]?.name && row.checksum === files[i]?.checksum),
  "Unrecognized migration history");

  const { rows: tables } = await db.query(`
    SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
      has_table_privilege('finance_app', c.oid, 'SELECT') AS readable,
      pg_get_userbyid(c.relowner) = 'finance_app' AS app_owned
    FROM pg_class c JOIN pg_namespace n ON c.relnamespace = n.oid
    WHERE n.nspname = 'finance' AND c.relkind IN ('r','p') ORDER BY c.relname`);
  const { rows: policies } = await db.query(`
    SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
    FROM pg_policies WHERE schemaname = 'finance' ORDER BY tablename, policyname`);
  const { rows: sequences } = await db.query(`
    SELECT sequencename, last_value FROM pg_sequences WHERE schemaname = 'finance' ORDER BY sequencename`);
  const { rows: constraints } = await db.query(`
    SELECT c.relname, k.conname, k.convalidated, pg_get_constraintdef(k.oid) AS definition
    FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
    WHERE c.relnamespace = 'finance'::regnamespace ORDER BY c.relname, k.conname`);
  const { rows: grants } = await db.query(`
    SELECT table_name, column_name, grantee, privilege_type FROM information_schema.column_privileges
    WHERE table_schema = 'finance' AND grantee IN ('PUBLIC','finance_app')
    ORDER BY table_name, column_name, grantee, privilege_type`);
  const data = new Map();
  for (const table of tables) {
    const name = table.relname;
    requireCheck(/^[a-z_][a-z0-9_]*$/.test(name) && !table.app_owned, "Unexpected finance table or owner");
    const journal = name === "schema_migrations";
    requireCheck(journal ? !table.readable : table.relrowsecurity &&
      policies.some(p => p.tablename === name && p.qual?.includes("app.user_id")), "Missing finance isolation");
    // Sort row digests, not plaintext rows. Includes duplicates and every
    // column, even fields not exposed through the application's ORM.
    const { rows } = await db.query(`
      SELECT ${journal ? "NULL::text" : "user_id"} AS principal, count(*) AS records,
        ${name === "transactions" ? "sum(amount)" : "NULL::numeric"} AS total,
        sha256(string_agg(digest, ''::bytea ORDER BY digest)) AS checksum
      FROM (SELECT ${journal ? "" : "user_id,"} ${name === "transactions" ? "amount," : ""}
        sha256(convert_to(to_jsonb(t)::text, 'UTF8')) AS digest
        FROM finance."${name}" t) hashes GROUP BY 1 ORDER BY 1`);
    data.set(name, rows);
  }
  return { tables, policies, sequences, constraints, grants, data };
}

export async function verifyConsolidation({ source, target, app, main }) {
  const clients = [...new Set([source, target, app, main])];
  try {
    for (const db of clients) {
      await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await db.query("SET LOCAL TIME ZONE 'UTC'; SET LOCAL statement_timeout = '60s'");
    }
    for (const db of new Set([source, target])) {
      // Fail instead of comparing two RLS-filtered subsets.
      await db.query("SET LOCAL row_security = off");
    }
    const expected = await inventory(source);
    if (source !== target) {
      const actual = await inventory(target);
      for (const key of Object.keys(expected)) {
        requireCheck(isDeepStrictEqual(expected[key], actual[key]), `Finance ${key} mismatch`);
      }
    }
    const users = new Set();
    for (const [name, rows] of expected.data) {
      if (name !== "schema_migrations") for (const row of rows) users.add(row.principal);
    }
    const { rowCount } = await main.query(`SELECT id FROM public."user" WHERE id = ANY($1::text[])`, [[...users]]);
    requireCheck(rowCount === users.size, "Finance user missing in main");
    const { rows: items } = await target.query(`
      SELECT item_id, user_id FROM finance.plaid_items WHERE status <> 'archived' ORDER BY item_id`);
    const index = await main.query("SELECT item_id, user_id FROM public.plaid_item_index ORDER BY item_id");
    requireCheck(isDeepStrictEqual(items, index.rows), "Plaid routing index mismatch");
    const role = await app.query(`
      SELECT current_user = 'finance_app' AND NOT rolsuper AND NOT rolbypassrls
        AND NOT has_table_privilege(current_user, 'public."user"', 'SELECT') AS restricted
      FROM pg_roles WHERE rolname = current_user`);
    requireCheck(role.rows[0]?.restricted, "Expected restricted finance_app role");
    const runtime = await main.query(`
      SELECT bool_and(NOT has_any_column_privilege(current_user, c.oid, 'SELECT,INSERT,UPDATE')
        AND NOT has_table_privilege(current_user, c.oid, 'DELETE,TRUNCATE')) AS restricted
      FROM pg_class c JOIN pg_namespace n ON c.relnamespace = n.oid
      WHERE n.nspname IN ('finance', 'finance_quarantine') AND c.relkind IN ('r','p')`);
    requireCheck(runtime.rows[0]?.restricted, "Main runtime has direct ledger privileges");
    const archive = await app.query(`SELECT 1 FROM pg_namespace WHERE nspname='finance_quarantine'
      AND has_schema_privilege(current_user, oid, 'USAGE')`);
    requireCheck(!archive.rowCount, "Quarantine accessible to finance runtime");
    const counts = new Map(expected.data.get("transactions").map(r => [r.principal, r.records]));
    for (const user of ["", ...users]) {
      await app.query("SELECT set_config('app.user_id', $1, true)", [user]);
      const result = await app.query(`SELECT count(*) AS n, count(*) FILTER (WHERE user_id <> $1) AS foreign_rows
        FROM finance.transactions`, [user]);
      requireCheck(result.rows[0].n === (counts.get(user) ?? "0") && result.rows[0].foreign_rows === "0",
        "Ledger visibility mismatch");
    }
    return { tables: expected.tables.length, verified: true };
  } finally {
    await Promise.allSettled(clients.map(db => db.query("ROLLBACK")));
  }
}

async function run(env) {
  requireCheck(env.DATABASE_URL && env.FINANCE_DATABASE_URL, "Missing runtime configuration");
  const together = databaseTarget(env.DATABASE_URL) === databaseTarget(env.FINANCE_DATABASE_URL);
  console.log({ sameConfiguredTarget: together });
  requireCheck(together, "Separate targets: verify on an isolated restored copy first");
  const owner = financeOwnerUrl(env);
  if (env.FINANCE_SOURCE_ADMIN_URL) {
    requireCheck(databaseTarget(env.FINANCE_SOURCE_ADMIN_URL) !== databaseTarget(owner),
      "Source and destination match; cannot verify a copy against itself");
  }
  const connect = connectionString => new pg.Client({ connectionString, connectionTimeoutMillis: 15000 });
  const target = connect(owner);
  const clients = {
    target, main: connect(mainRuntimeUrl(env)), app: connect(env.FINANCE_DATABASE_URL),
    source: env.FINANCE_SOURCE_ADMIN_URL ? connect(env.FINANCE_SOURCE_ADMIN_URL) : target,
  };
  const unique = [...new Set(Object.values(clients))];
  try {
    for (const client of unique) await client.connect();
    console.log({ comparedSource: clients.source !== target, ...await verifyConsolidation(clients) });
  } finally {
    await Promise.allSettled(unique.map(client => client.end()));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--production-only") && process.env.VERCEL_ENV !== "production") {
    console.log("Skipping hosted finance verification outside production");
  } else run(process.env).catch(error => {
    console.error(error instanceof CheckFailed ? error.message : "Finance verification could not complete");
    process.exitCode = 1;
  });
}
