import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import type { TestContext } from "node:test";
import { Client, type Pool } from "pg";
import { schema } from "../../lib/finance/db/index.ts";
import { financeMigrations, migrateFinance } from "../../scripts/migrate-finance.mjs";

/** Never use an existing database, even for role creation or migration setup. */
export async function startFinancePostgres(t: TestContext, { migrate = true } = {}) {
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
    alter default privileges in schema finance grant select, insert, update, delete on tables to finance_app;
    do $$ declare tbl text; begin
      for tbl in select tablename from pg_tables where schemaname = 'finance' loop
        execute format('alter table finance.%I enable row level security', tbl);
        execute format('create policy user_isolation on finance.%I
          using (user_id = current_setting(''app.user_id'', true))', tbl);
      end loop;
    end $$;
  `);
  if (migrate) {
    // Simulate the original manual rollout before the first journaled build.
    for (const { version, sql } of financeMigrations()) {
      if (version <= 16) await owner.query(sql);
    }
    await migrateFinance(owner);
  }
  return owner;
}
