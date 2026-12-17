import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import type { TestContext } from "node:test";
import type { Pool } from "pg";
import { getDb } from "../../lib/db/client.ts";

/** The application pool is lazy. Set up its private socket before first use. */
export async function chatPostgres(t: TestContext): Promise<Pool> {
  const dir = mkdtempSync("/tmp/pearl-chat-");
  const data = `${dir}/db`;
  const previous = process.env.DATABASE_URL;
  let started = false;
  let pool: Pool | undefined;
  t.after(async () => {
    await pool?.end();
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
    if (started) execFileSync("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    rmSync(dir, { recursive: true, force: true });
  });
  execFileSync("initdb", ["-D", data, "-U", "tester", "-A", "trust", "--no-sync", "--locale=C", "-E", "UTF8"]);
  execFileSync("pg_ctl", ["-D", data, "-l", `${dir}/log`, "-o", `-k ${dir} -h '' -p 5432`, "-w", "start"]);
  started = true;
  process.env.DATABASE_URL = `postgresql://tester@localhost:5432/postgres?host=${encodeURIComponent(dir)}`;
  pool = (getDb() as unknown as { $client: Pool }).$client;
  assert.equal((await pool.query("SHOW unix_socket_directories")).rows[0].unix_socket_directories, dir);
  return pool;
}
