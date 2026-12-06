/**
 * Apply finance.plaid_items last_successful_update column.
 *
 * Requires a Neon **owner** connection (not finance_app):
 *   DATABASE_URL_UNPOOLED=... node scripts/apply-plaid-last-successful-update-migration.mjs
 *
 * Or paste lib/finance/db/migrations/0008_plaid_last_successful_update.sql in the Neon SQL editor.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));
const sqlPath = join(
  __dirname,
  "../lib/finance/db/migrations/0008_plaid_last_successful_update.sql",
);

const url =
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.DATABASE_URL;

if (!url) {
  console.error(
    "Set DATABASE_URL_UNPOOLED (Neon owner role) before running this script.",
  );
  process.exit(1);
}

const sql = readFileSync(sqlPath, "utf8");
const client = new pg.Client({
  connectionString: url,
  ssl: { rejectUnauthorized: false },
});

await client.connect();
try {
  await client.query(sql);
  const cols = await client.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'finance' AND table_name = 'plaid_items'
       AND column_name = 'last_successful_update'
     ORDER BY 1`,
  );
  console.log(
    "ok:",
    cols.rows.map((r) => r.column_name).join(", ") || "(no columns found)",
  );
} finally {
  await client.end();
}
