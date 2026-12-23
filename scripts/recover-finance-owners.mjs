import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { financeOwnerUrl } from "./migrate-finance.mjs";
import { inventory } from "./verify-finance-consolidation.mjs";

// One-off recovery, not a migration. A new incident needs its own reviewed
// inventory. Never infer an owner from a name, device, or bank account.
const childFirst = [
  "classification_reviews", "transactions", "merchant_keys", "merchants",
  "agent_category_memory", "agent_insights", "bill_suggestions", "accounts",
  "plaid_items", "categories", "category_groups", "entities", "future_plans",
  "tax_profiles", "tax_year_params", "tax_year_profiles",
];

class RecoveryError extends Error {}
function check(ok, reason) {
  if (!ok) throw new RecoveryError(reason);
}

async function provisionRuntime(db, password) {
  check(/^[0-9a-f]{64}$/.test(password ?? ""), "Invalid runtime configuration");
  // Parameterize the secret and keep it out of the command line and SQL text.
  // Never alter an existing role or its password during an incident recovery.
  await db.query("SELECT set_config('pearl.runtime_password', $1, true)", [password]);
  await db.query(`
    SET LOCAL password_encryption = 'scram-sha-256';
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pearl_main_runtime') THEN
        EXECUTE format('CREATE ROLE pearl_main_runtime LOGIN NOINHERIT PASSWORD %L',
          current_setting('pearl.runtime_password'));
      END IF;
    END $$;
    GRANT USAGE ON SCHEMA public, body TO pearl_main_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public, body TO pearl_main_runtime;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public, body TO pearl_main_runtime;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public, body
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO pearl_main_runtime;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public, body
      GRANT USAGE, SELECT ON SEQUENCES TO pearl_main_runtime;
  `);
  const { rows } = await db.query(`
    SELECT rolcanlogin, rolinherit, rolsuper, rolbypassrls
    FROM pg_roles WHERE rolname = 'pearl_main_runtime'
  `);
  check(rows.length === 1 && rows[0].rolcanlogin && !rows[0].rolinherit &&
    !rows[0].rolsuper && !rows[0].rolbypassrls, "Unsafe existing main runtime role");
}

export async function recoverOwners(db, { password, expected, commit = false }) {
  await db.query("BEGIN");
  try {
    await db.query(`
      SET LOCAL statement_timeout = '30s';
      SET LOCAL lock_timeout = '3s';
      SET LOCAL TIME ZONE 'UTC';
      SET LOCAL row_security = off;
      SELECT pg_advisory_xact_lock(hashtext('pearl.finance.migrations'));
    `);
    const { rows: tables } = await db.query(`SELECT relname FROM pg_class
      WHERE relnamespace='finance'::regnamespace AND relkind IN ('r','p') ORDER BY relname`);
    check(tables.every(t => /^[a-z_][a-z0-9_]*$/.test(t.relname)), "Unexpected ledger identifier");
    // Block racing writes, including identity creation/deletion, not reads.
    const locks = tables.map(t => `finance."${t.relname}"`).join(", ");
    await db.query(`LOCK TABLE public."user", public.plaid_item_index, ${locks} IN SHARE ROW EXCLUSIVE MODE`);
    const before = await inventory(db);
    const principals = new Set();
    for (const [name, rows] of before.data) {
      if (name !== "schema_migrations") for (const r of rows) principals.add(r.principal);
    }
    const { rows: found } = await db.query(`SELECT id FROM public."user" WHERE id = ANY($1::text[])`, [[...principals]]);
    for (const { id } of found) principals.delete(id);
    const missing = [...principals];
    const affected = {};
    for (const [name, rows] of before.data) {
      const n = rows.reduce((sum, r) => sum + (principals.has(r.principal) ? Number(r.records) : 0), 0);
      if (n) affected[name] = n;
    }
    check(missing.length > 0 && missing.every(Boolean) && missing.length === expected.users &&
      isDeepStrictEqual(affected, expected.tables) && Object.keys(affected).every(k => childFirst.includes(k)),
    "Unmatched inventory changed");
    const routes = await db.query(`
      SELECT p.item_id, p.user_id, i.user_id AS routed_to
      FROM (SELECT item_id, user_id FROM finance.plaid_items WHERE status <> 'archived') p
      FULL JOIN public.plaid_item_index i USING (item_id)`);
    check(new Set(routes.rows.map(r => r.item_id)).size === routes.rowCount &&
      routes.rows.every(r => r.user_id && (!r.routed_to || (r.routed_to === r.user_id && !principals.has(r.user_id)))),
    "Conflicting Plaid routing");
    const repair = routes.rows.filter(r => !r.routed_to && !principals.has(r.user_id));
    check(repair.length === expected.routes, "Missing route count changed");
    const external = await db.query(`SELECT 1 FROM pg_constraint WHERE contype='f'
      AND confrelid IN (SELECT oid FROM pg_class WHERE relnamespace='finance'::regnamespace)
      AND conrelid NOT IN (SELECT oid FROM pg_class WHERE relnamespace='finance'::regnamespace)`);
    check(!external.rowCount, "External ledger references need review");
    await provisionRuntime(db, password);
    await db.query(`
      CREATE SCHEMA IF NOT EXISTS finance_quarantine;
      REVOKE ALL ON SCHEMA finance_quarantine FROM PUBLIC, finance_app, pearl_main_runtime;
    `);
    const archive = await db.query(`
      SELECT pg_get_userbyid(nspowner) = current_user AS owner
      FROM pg_namespace WHERE nspname = 'finance_quarantine'
    `);
    check(archive.rows.length === 1 && archive.rows[0].owner,
      "Unexpected quarantine schema owner");
    // Copy every column before removing any active row. Typed, owner-only
    // tables preserve the original IDs, encrypted values and timestamps.
    for (const name of childFirst.filter(key => affected[key])) {
      const recoveryTable = `finance_recovery_${name}`;
      await db.query(`CREATE TEMP TABLE "${recoveryTable}" ON COMMIT DROP AS
        SELECT * FROM finance."${name}" WHERE user_id=ANY($1::text[])`, [missing]);
      const { rows } = await db.query(`
        SELECT user_id AS principal, count(*) AS records,
          ${name === "transactions" ? "sum(amount)" : "NULL::numeric"} AS total,
          sha256(string_agg(digest, ''::bytea ORDER BY digest)) AS checksum
        FROM (SELECT user_id, ${name === "transactions" ? "amount," : ""}
          sha256(convert_to(to_jsonb(t)::text,'UTF8')) AS digest FROM "${recoveryTable}" t) q
        GROUP BY 1 ORDER BY 1`);
      check(isDeepStrictEqual(rows, before.data.get(name).filter(r => principals.has(r.principal))),
        "Archive checksum mismatch");
      await db.query(`CREATE TABLE IF NOT EXISTS finance_quarantine."${name}" AS
        SELECT * FROM finance."${name}" WITH NO DATA`);
      const archived = await db.query(`INSERT INTO finance_quarantine."${name}"
        SELECT * FROM "${recoveryTable}"`);
      check(archived.rowCount === affected[name], "Unexpected archive row change");
    }
    await db.query(`REVOKE ALL ON ALL TABLES IN SCHEMA finance_quarantine FROM PUBLIC, finance_app, pearl_main_runtime`);
    for (const name of childFirst.filter(key => affected[key])) {
      const result = await db.query(`DELETE FROM finance."${name}" WHERE user_id=ANY($1::text[])`, [missing]);
      check(result.rowCount === affected[name], "Unexpected dependent row change");
    }
    const after = await inventory(db);
    for (const [name, rows] of before.data) {
      check(isDeepStrictEqual(after.data.get(name), rows.filter(r => !principals.has(r.principal))),
        "A retained ledger would change");
    }
    const restored = await db.query(`INSERT INTO public.plaid_item_index (item_id, user_id)
      SELECT p.item_id, u.id FROM finance.plaid_items p JOIN public."user" u ON u.id=p.user_id
      WHERE p.status <> 'archived' AND p.item_id=ANY($1::text[])`, [repair.map(r => r.item_id)]);
    check(restored.rowCount === expected.routes, "Could not restore verified routes");
    const denied = await db.query(`SELECT 1 FROM pg_class c
      WHERE c.relnamespace IN ('finance'::regnamespace, 'finance_quarantine'::regnamespace)
      AND c.relkind IN ('r','p') AND (
        has_any_column_privilege('pearl_main_runtime', c.oid, 'SELECT,INSERT,UPDATE')
        OR has_table_privilege('pearl_main_runtime', c.oid, 'DELETE,TRUNCATE'))`);
    check(!denied.rowCount, "Main role not isolated");
    await db.query(commit ? "COMMIT" : "ROLLBACK");
    return { committed: commit, quarantinedOwners: missing.length, restoredRoutes: restored.rowCount };
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

async function run(env) {
  check(env.VERCEL_ENV === "production" && !env.FINANCE_SOURCE_ADMIN_URL, "Expected consolidated production");
  const db = new pg.Client({ connectionString: financeOwnerUrl(env), connectionTimeoutMillis: 15000 });
  try {
    await db.connect();
    console.log("Finance recovery", await recoverOwners(db, {
      password: env.PEARL_MAIN_RUNTIME_PASSWORD,
      expected: JSON.parse(env.PEARL_RECOVERY_EXPECTED),
      commit: process.argv.includes("--commit"),
    }));
  } finally {
    await db.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(process.env).catch(error => {
    console.error("Recovery stopped:", error instanceof RecoveryError ? error.message : error.code ?? "invalid configuration");
    process.exitCode = 1;
  });
}
