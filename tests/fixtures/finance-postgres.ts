import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { TestContext } from "node:test";
import { Client, type Pool } from "pg";
import { schema } from "../../lib/finance/db/index.ts";

/** Never use an existing database, even for role creation or migration setup. */
export async function startFinancePostgres(t: TestContext) {
  const globals = globalThis as typeof globalThis & { __financeDb?: { pool: Pool } };
  assert.equal(globals.__financeDb, undefined, "Run in an isolated node --test process");
  const previous = process.env.FINANCE_DATABASE_URL;
  const socket = mkdtempSync("/tmp/pearl-finance-");
  const data = `${socket}/data`;
  const owner = new Client({ host: socket, port: 5432, database: "postgres", user: "tester" });
  let started = false;
  t.after(async () => {
    try {
      await Promise.all([owner.end(), globals.__financeDb?.pool.end()]);
    } finally {
      delete globals.__financeDb;
      if (previous === undefined) delete process.env.FINANCE_DATABASE_URL;
      else process.env.FINANCE_DATABASE_URL = previous;
      if (started) execFileSync("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
      rmSync(socket, { recursive: true, force: true });
    }
  });
  execFileSync("initdb", ["-D", data, "-U", "tester", "-A", "trust", "--no-sync", "--locale=C", "-E", "UTF8"]);
  execFileSync("pg_ctl", ["-D", data, "-l", `${socket}/log`, "-o", `-k ${socket} -h '' -p 5432`, "-w", "start"]);
  started = true;
  process.env.FINANCE_DATABASE_URL = `postgresql://finance_app@${encodeURIComponent(socket)}:5432/postgres`;
  await owner.connect();

  // Derive the base tables, defaults, keys and indexes from the real schema.
  // The original per-user policies are not part of the Drizzle declarations.
  const { generateDrizzleJson, generateMigration } = await import("drizzle-kit/api");
  const empty = generateDrizzleJson({});
  const base = generateDrizzleJson(schema, empty.id, ["finance"]);
  await owner.query((await generateMigration(empty, base)).join("\n"));
  await owner.query(`
    create role finance_app login;
    grant usage on schema finance to finance_app;
    grant select, insert, update, delete on all tables in schema finance to finance_app;
    do $$ declare tbl text; begin
      for tbl in select tablename from pg_tables where schemaname = 'finance' loop
        execute format('alter table finance.%I enable row level security', tbl);
        execute format('create policy user_isolation on finance.%I
          using (user_id = current_setting(''app.user_id'', true))', tbl);
      end loop;
    end $$;
  `);
  const migrations = [
    "0011_plaid_sync", "0012_account_statements", "0013_tax_document_review",
    "0014_classification_review", "0015_estimated_payment_links", "0016_prior_year_agi",
  ].map(name => readFileSync(new URL(`../../lib/finance/db/migrations/${name}.sql`, import.meta.url), "utf8"));
  // A deployment retry must be harmless. New tables get only the migration grants.
  for (const migration of [...migrations, ...migrations]) await owner.query(migration);
  return owner;
}
