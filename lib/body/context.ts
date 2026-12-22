import { AsyncLocalStorage } from "node:async_hooks";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { mainRuntimeUrl } from "../db/runtime-url.mjs";

type BodyDb = ReturnType<typeof drizzle>;
type BodyContext = { userId: string; tx: Parameters<Parameters<BodyDb["transaction"]>[0]>[0] };

const als = new AsyncLocalStorage<BodyContext>();
let database: BodyDb | undefined;

// The main runtime no longer owns body tables. Their existing RLS policies
// require the caller ID and queries to run in the same Postgres transaction.
export function runAsUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  if (!userId) throw new Error("runAsUser requires a userId");
  database ??= drizzle(new Pool({
    connectionString: mainRuntimeUrl(process.env), max: 5, connectionTimeoutMillis: 10000,
  }));
  return database.transaction(async tx => {
    await tx.execute(sql`SELECT set_config('app.user_id', ${userId}, true)`);
    return als.run({ userId, tx }, fn);
  });
}

export function bodyTransaction() {
  const store = als.getStore();
  if (!store) throw new Error("Body transaction requires runAsUser");
  return store.tx;
}

export function getUserId(): string {
  const store = als.getStore();
  if (!store) throw new Error("getUserId() called outside runAsUser");
  return store.userId;
}
