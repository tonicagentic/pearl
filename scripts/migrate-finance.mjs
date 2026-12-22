import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

const directory = new URL("../lib/finance/db/migrations/", import.meta.url);
// 0002–0010 were provisioned manually. Some rewrite data; never replay them.
const firstVersion = 11;

export function financeMigrations() {
  const files = readdirSync(directory).filter(name => name.endsWith(".sql")).sort();
  const migrations = [];
  for (const name of files) {
    if (!/^\d{4}_[a-z0-9_]+\.sql$/.test(name)) throw new Error(`Invalid migration: ${name}`);
    const version = Number(name.slice(0, 4));
    if (version < firstVersion) continue;
    if (version !== firstVersion + migrations.length) {
      throw new Error(`Missing or duplicate finance migration before ${name}`);
    }
    const sql = readFileSync(new URL(name, directory), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    migrations.push({ version, name, sql, checksum });
  }
  if (!migrations.length) throw new Error("Missing finance migration files");
  return migrations;
}

// Normalize Neon direct / pooled endpoints without logging connection details.
export function databaseTarget(value) {
  const url = new URL(value);
  const host = url.hostname.replace(/-pooler(?=\..*\.neon\.tech$)/, "");
  return [host, url.port || "5432", url.pathname].join("/");
}

export function financeOwnerUrl(env) {
  const owner = env.FINANCE_DATABASE_ADMIN_URL || env.DATABASE_URL_UNPOOLED || env.POSTGRES_URL_NON_POOLING;
  if (!owner || !env.FINANCE_DATABASE_URL) {
    throw new Error("Finance migrations require FINANCE_DATABASE_URL and a finance owner connection");
  }
  if (databaseTarget(owner) !== databaseTarget(env.FINANCE_DATABASE_URL) ||
      new URL(owner).username === "finance_app" || new URL(env.FINANCE_DATABASE_URL).username !== "finance_app") {
    throw new Error("Expected an owner connection to the same database as FINANCE_DATABASE_URL");
  }
  if (env.VERCEL_ENV === "production" &&
      (!env.DATABASE_URL || databaseTarget(env.DATABASE_URL) !== databaseTarget(owner))) {
    throw new Error("Main and finance production targets differ; verify consolidation before migrating");
  }
  return owner;
}

export async function migrateFinance(client) {
  const migrations = financeMigrations();
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '60s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('pearl.finance.migrations'))");
    await client.query(`
      SELECT 'finance.money_goals'::regclass, 'finance.bill_suggestions'::regclass;
      CREATE TABLE IF NOT EXISTS finance.schema_migrations (
        version integer PRIMARY KEY,
        name text NOT NULL,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
      REVOKE ALL ON finance.schema_migrations FROM PUBLIC, finance_app;
    `);
    const { rows } = await client.query("SELECT * FROM finance.schema_migrations ORDER BY version");
    for (const [i, row] of rows.entries()) {
      const file = migrations[i];
      if (file?.version !== row.version || file.name !== row.name || file.checksum !== row.checksum) {
        throw new Error(`Finance migration history differs at ${row.version}; add a new file instead`);
      }
    }
    const pending = migrations.slice(rows.length);
    for (const { version, name, sql, checksum } of pending) {
      await client.query(sql);
      await client.query(
        "INSERT INTO finance.schema_migrations (version, name, checksum) VALUES ($1, $2, $3)",
        [version, name, checksum],
      );
    }
    await client.query("COMMIT");
    return pending.map(file => file.name);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function main() {
  if (process.env.VERCEL_ENV !== "production") {
    console.log("Skipping finance migrations outside Vercel production");
    return;
  }
  const client = new pg.Client({
    connectionString: financeOwnerUrl(process.env),
    connectionTimeoutMillis: 15000,
  });
  await client.connect();
  try {
    const applied = await migrateFinance(client);
    console.log(applied.length ? `Applied finance migrations: ${applied.join(", ")}` : "Finance schema up to date");
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    // Do not print connection details or database values to build logs.
    console.error("Finance migration failed:", error.code === "ERR_INVALID_URL" ? "invalid configuration" :
      error.code || (error instanceof TypeError ? "invalid configuration" : error.message));
    process.exitCode = 1;
  });
}
