import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { financeMigrations, financeOwnerUrl, migrateFinance } from "../scripts/migrate-finance.mjs";
import { startFinancePostgres } from "./fixtures/finance-postgres.ts";

test("only production builds require matching finance owner and app targets", () => {
  const env = {
    FINANCE_DATABASE_URL: "postgresql://finance_app@ep-test-pooler.us-east-1.aws.neon.tech/neondb",
    DATABASE_URL_UNPOOLED: "postgresql://owner@ep-test.us-east-1.aws.neon.tech/neondb",
  };
  assert.equal(financeOwnerUrl(env), env.DATABASE_URL_UNPOOLED);
  const production = { ...env, VERCEL_ENV: "production", DATABASE_URL: env.FINANCE_DATABASE_URL.replace("finance_app", "pearl_app") };
  assert.equal(financeOwnerUrl(production), env.DATABASE_URL_UNPOOLED);
  assert.throws(() => execFileSync(process.execPath, ["scripts/verify-finance-consolidation.mjs"], {
    env: { ...production, FINANCE_SOURCE_ADMIN_URL: production.DATABASE_URL },
    stdio: "pipe",
  }), /cannot verify a copy against itself/);
  assert.throws(() => financeOwnerUrl({ ...production, DATABASE_URL: production.DATABASE_URL + "_other" }), /targets differ/);
  assert.throws(() => financeOwnerUrl({ ...production, DATABASE_URL: production.DATABASE_URL.replace("ep-test", "ep-other") }), /targets differ/);
  assert.throws(() => financeOwnerUrl({ ...production, FINANCE_DATABASE_URL: env.DATABASE_URL_UNPOOLED }));
  for (const owner of ["", env.FINANCE_DATABASE_URL, env.DATABASE_URL_UNPOOLED + "2",
    env.DATABASE_URL_UNPOOLED.replace("ep-test", "ep-other")]) {
    assert.throws(() => financeOwnerUrl({ ...env, DATABASE_URL_UNPOOLED: owner }));
  }
  const run = (stage: string) => execFileSync(process.execPath, ["scripts/migrate-finance.mjs"], {
    env: { VERCEL_ENV: stage }, encoding: "utf8", stdio: "pipe",
  });
  assert.match(run("preview"), /Skipping/);
  assert.throws(() => run("production"), /require FINANCE_DATABASE_URL/);
});

test("finance migrations roll back as a batch, skip on retry and protect history", {
  skip: process.env.PEARL_TEST_FINANCE_PG !== "1",
}, async t => {
  const db = await startFinancePostgres(t, { migrate: false });
  await db.query("ALTER TABLE finance.tax_year_profiles RENAME TO missing_profiles");
  await assert.rejects(migrateFinance(db), /tax_year_profiles/);
  assert.deepEqual((await db.query(`
    SELECT to_regclass('finance.schema_migrations') AS history,
           to_regclass('finance.account_statements') AS statements
  `)).rows, [{ history: null, statements: null }]);
  await db.query("ALTER TABLE finance.missing_profiles RENAME TO tax_year_profiles");
  assert.deepEqual(await migrateFinance(db), financeMigrations().map(m => m.name));
  assert.deepEqual(await migrateFinance(db), []);
  assert.deepEqual((await db.query(`
    SELECT has_table_privilege('finance_app','finance.schema_migrations','SELECT,INSERT,UPDATE,DELETE') AS history,
           has_column_privilege('finance_app','finance.classification_reviews','legs','UPDATE') AS evidence,
           has_column_privilege('finance_app','finance.classification_reviews','resolution','UPDATE') AS resolve
  `)).rows, [{ history: false, evidence: false, resolve: true }]);
  await db.query("UPDATE finance.schema_migrations SET checksum = 'changed' WHERE version = 11");
  await assert.rejects(migrateFinance(db), /history differs at 11/);
});
