import { fileURLToPath } from "node:url";
import pg from "pg";
import { financeOwnerUrl } from "./migrate-finance.mjs";
import { inventory } from "./verify-finance-consolidation.mjs";

// Aggregate-only incident inventory. Never print owner IDs, connection
// strings, row contents, checksums, or financial totals.
export async function inspectFinanceOrphans(db) {
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await db.query(`
      SET LOCAL row_security = off;
      SET LOCAL statement_timeout = '60s';
      SET LOCAL TIME ZONE 'UTC';
    `);
    const snapshot = await inventory(db);
    const missingOwners = new Set();
    for (const [name, rows] of snapshot.data) {
      if (name === "schema_migrations") continue;
      for (const row of rows) missingOwners.add(row.principal);
    }

    const found = await db.query(
      `SELECT id FROM public."user" WHERE id = ANY($1::text[])`,
      [[...missingOwners]],
    );
    for (const { id } of found.rows) missingOwners.delete(id);

    const tables = {};
    for (const [name, rows] of snapshot.data) {
      const count = rows.reduce(
        (sum, row) =>
          sum + (missingOwners.has(row.principal) ? Number(row.records) : 0),
        0,
      );
      if (count > 0) tables[name] = count;
    }

    const routes = await db.query(`
      SELECT p.item_id, p.user_id, i.user_id AS routed_to
      FROM (
        SELECT item_id, user_id
        FROM finance.plaid_items
        WHERE status <> 'archived'
      ) p
      FULL JOIN public.plaid_item_index i USING (item_id)
    `);
    const uniqueRouteItems = new Set(routes.rows.map((row) => row.item_id));
    const conflictingRoutes = routes.rows.filter(
      (row) =>
        !row.user_id ||
        (row.routed_to &&
          (row.routed_to !== row.user_id || missingOwners.has(row.user_id))),
    ).length;
    const repairableRoutes = routes.rows.filter(
      (row) => !row.routed_to && !missingOwners.has(row.user_id),
    ).length;

    return {
      users: missingOwners.size,
      routes: repairableRoutes,
      tables,
      conflictingRoutes,
      duplicateRouteItems: routes.rowCount - uniqueRouteItems.size,
    };
  } finally {
    await db.query("ROLLBACK");
  }
}

async function run(env) {
  const db = new pg.Client({
    connectionString: financeOwnerUrl(env),
    connectionTimeoutMillis: 15_000,
  });
  try {
    await db.connect();
    console.log("Finance orphan inventory", await inspectFinanceOrphans(db));
  } finally {
    await db.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(process.env).catch((error) => {
    console.error("Finance inventory failed:", error?.code ?? "invalid configuration");
    process.exitCode = 1;
  });
}
