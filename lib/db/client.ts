import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeonHttp, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { drizzle as drizzleNodePostgres } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { wrapAsyncQuery } from "@/lib/observability/db-error";
import * as schema from "./schema.ts";
import * as bodySchema from "./body-schema.ts";

const fullSchema = { ...schema, ...bodySchema };

let database: NeonHttpDatabase<typeof fullSchema> | null = null;

/**
 * Production uses neon-http, which does **not** support SQL transactions
 * (`BEGIN`/`COMMIT`). Multi-step writes (chat merge, file revisions, billing)
 * must stay idempotent via unique keys / upserts — do not assume atomic
 * rollback across statements. Localhost URLs use node-postgres (transactions
 * work there) so local tests can still exercise transactional paths.
 */

export function isDatabaseConfigured() {
  return Boolean(process.env.DATABASE_URL?.trim());
}

// Local development uses a plain Postgres server (for example Postgres.app),
// which the Neon HTTP driver cannot talk to. Route localhost URLs through
// node-postgres; anything else keeps the Neon serverless driver.
function isLocalDatabaseUrl(url: string) {
  try {
    return ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

const MAIN_QUERY_TIMEOUT_MS = 20_000;

function instrumentPool(pool: Pool): Pool {
  const original = pool.query.bind(pool);
  pool.query = wrapAsyncQuery(
    ((...args: unknown[]) => original(...(args as Parameters<Pool["query"]>))) as (
      ...args: unknown[]
    ) => Promise<unknown>,
    "main",
    MAIN_QUERY_TIMEOUT_MS,
  ) as Pool["query"];
  return pool;
}

function instrumentNeon<T extends { query: (...args: never[]) => Promise<unknown> }>(
  client: T,
): T {
  const original = client.query.bind(client);
  client.query = wrapAsyncQuery(
    ((...args: never[]) => original(...args)) as T["query"],
    "main",
    MAIN_QUERY_TIMEOUT_MS,
  ) as T["query"];
  return client;
}

export function getDb() {
  if (!database) {
    const url = process.env.DATABASE_URL?.trim();

    if (!url) {
      throw new Error("DATABASE_URL is required. Add Neon to this Vercel project first.");
    }

    database = (
      isLocalDatabaseUrl(url)
        ? drizzleNodePostgres({ client: instrumentPool(new Pool({ connectionString: url })), schema: fullSchema })
        : drizzleNeonHttp({ client: instrumentNeon(neon(url)), schema: fullSchema })
    ) as NeonHttpDatabase<typeof fullSchema>;
  }

  return database;
}

export const db = new Proxy({} as NeonHttpDatabase<typeof fullSchema>, {
  get(_, prop) {
    return (getDb() as unknown as Record<string | symbol, unknown>)[prop];
  },
});

let schemaProbe: { url: string; expires: number; ready: Promise<boolean> } | undefined;

// Route handlers and eve hooks don't share React's render cache. Coalesce
// concurrent readiness probes, and briefly reuse only successful schema
// checks. This never caches viewer, ownership, allowance or usage data.
export async function isDatabaseSchemaReady(): Promise<boolean> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return false;
  if (schemaProbe && schemaProbe.url === url && schemaProbe.expires > performance.now()) return schemaProbe.ready;
  const probe = { url, expires: performance.now() + 30_000, ready: checkSchema(url) };
  schemaProbe = probe;
  const ready = await probe.ready;
  if (!ready && schemaProbe === probe) schemaProbe = undefined;
  return ready;
}

async function checkSchema(url: string): Promise<boolean> {
  const readinessQuery = `
      select
        to_regclass('public.account') is not null as account_ready,
        to_regclass('public.chat') is not null as chat_ready,
        to_regclass('public.chat_event') is not null as chat_event_ready,
        to_regclass('public.session') is not null as session_ready,
        to_regclass('public."user"') is not null as user_ready,
        to_regclass('public.verification') is not null as verification_ready
  `;

  if (isLocalDatabaseUrl(url)) {
    const pool = instrumentPool(new Pool({ connectionString: url }));

    try {
      const result = await pool.query<{
        readonly account_ready: boolean;
        readonly chat_event_ready: boolean;
        readonly chat_ready: boolean;
        readonly session_ready: boolean;
        readonly user_ready: boolean;
        readonly verification_ready: boolean;
      }>(readinessQuery);

      return Boolean(
        result.rows[0] &&
          result.rows[0].account_ready &&
          result.rows[0].chat_ready &&
          result.rows[0].chat_event_ready &&
          result.rows[0].session_ready &&
          result.rows[0].user_ready &&
          result.rows[0].verification_ready,
      );
    } catch {
      return false;
    } finally {
      await pool.end();
    }
  }

  try {
    const sql = instrumentNeon(neon(url));
    const rows = (await sql.query(readinessQuery)) as unknown as [
      {
        readonly account_ready: boolean;
        readonly chat_event_ready: boolean;
        readonly chat_ready: boolean;
        readonly session_ready: boolean;
        readonly user_ready: boolean;
        readonly verification_ready: boolean;
      },
    ];
    const result = rows[0];
    const ready = Boolean(
      result?.account_ready &&
        result.chat_ready &&
        result.chat_event_ready &&
        result.session_ready &&
        result.user_ready &&
        result.verification_ready,
    );

    return ready;
  } catch {
    return false;
  }
}
