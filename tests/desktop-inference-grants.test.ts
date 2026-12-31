import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { chatPostgres } from "./fixtures/chat-postgres.ts";

test("desktop run grants authorize only one login, issuer, Code session and model", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async (t) => {
  const pool = await chatPostgres(t);
  await pool.query(`
    create table "user" (id text primary key, is_anonymous boolean not null default false);
    create table "session" (id text primary key, user_id text, expires_at timestamp);
    insert into "user"(id) values ('a'), ('b');
    insert into "session" values ('login-a', 'a', timezone('UTC', now()) + interval '1 hour'),
      ('login-b', 'b', timezone('UTC', now()) + interval '2 minutes');
  `);
  await pool.query(readFileSync("lib/db/migrations/0113_desktop_run_grants.sql", "utf8"));
  const sources: Record<string, string> = {
    "@/lib/setup": `export const getSetupStatus = () => ({ appReady: true, authMode: "email", storageMode: "database" })`,
    "@/lib/session": `export const getServerViewer = (_, headers) => {
      const token = headers.get("authorization");
      if (token === "Bearer a" || token === "Bearer b") return { id: token.slice(-1) };
      return token === "Bearer anonymous" ? { id: "guest", isAnonymous: true } : null;
    }`,
    "@/lib/auth": `export const auth = { api: { getSession: async ({headers}) => {
      if (headers.has("cookie")) throw Error("Unexpected cookie");
      const userId = headers.get("authorization").slice(-1);
      return {session: {userId, id: "login-" + userId}};
    } } }`,
    "@/lib/rate-limit": `export class RateLimitError extends Error {}
      export const enforceRateLimit = async ({prefix, key}) => {
        if (prefix === "desktop-inference" && key !== "a") throw Error("Wrong rate limit scope");
      };`,
    "@/lib/billing/ledger": `
      export const usage = [];
      export const assertCanSpend = async ({userId}) => ({ok: userId === "a", reservationId: "hold"});
      export const recordUsage = async input => usage.push(input);
      export const releaseReservation = async () => {};
    `,
  };
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (Object.hasOwn(sources, name)) return {
        shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(sources[name]!)}`,
      };
      return next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const previous = process.env.AI_GATEWAY_API_KEY;
  process.env.AI_GATEWAY_API_KEY = "gateway-test";
  t.after(() => {
    if (previous === undefined) delete process.env.AI_GATEWAY_API_KEY;
    else process.env.AI_GATEWAY_API_KEY = previous;
  });
  const gateway = t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    assert.deepEqual(init.headers, { authorization: "Bearer gateway-test", "content-type": "application/json" });
    assert.equal(JSON.parse(String(init.body)).model, "openai/gpt-6.2-sol");
    return new Response('data: {"usage":{"cost":0.04}}\n\ndata: [DONE]\n\n');
  });
  const grants = await import("../app/api/desktop-inference/grants/route.ts");
  const { POST } = await import("../app/api/desktop-inference/chat/completions/route.ts");
  const { usage } = await import("@/lib/billing/ledger");
  const sessionID = randomUUID();
  const base = "https://pearl.test/api/desktop-inference";
  const issue = (authorization = "Bearer a", model = "auto", session = sessionID) =>
    grants.POST(new Request(`${base}/grants`, {
      method: "POST", headers: { authorization, cookie: "example=ignored" },
      body: JSON.stringify({ sessionID: session, model, accountId: "b" }),
    }));
  const headers = (token: string) => ({ authorization: `PearlRun ${token}`, "x-pearl-code-session": sessionID });
  const infer = (token: string, extra = {}, model = "auto", issuer = base) =>
    POST(new Request(`${issuer}/chat/completions`, {
      method: "POST", headers: { ...headers(token), "x-pearl-model": "auto", ...extra },
      body: JSON.stringify({ model, messages: [] }),
    }));
  const revoke = (token: string) => grants.DELETE(new Request(`${base}/grants`, {
    method: "DELETE", headers: headers(token),
  }));

  assert.equal((await issue("Bearer anonymous")).status, 401);
  assert.equal((await issue("Bearer a", "not-a-model")).status, 400);
  assert.equal((await issue("Bearer a", "constructor")).status, 400);
  assert.equal((await issue("Bearer a", "auto", "bad")).status, 400);
  const response = await issue();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control")!, /no-store/);
  const { token, expiresAt } = await response.json();
  assert.ok(expiresAt > Date.now() / 1000 && expiresAt <= Date.now() / 1000 + 901);
  const stored = (await pool.query("select * from desktop_run_grant")).rows[0];
  assert.notEqual(stored.token_hash, token);
  assert.equal(stored.auth_session_id, "login-a");
  assert.equal(stored.user_id, "a");
  assert.equal((await issue(`PearlRun ${token}`)).status, 401);
  assert.equal((await infer(token, { "x-pearl-code-session": randomUUID() })).status, 401);
  assert.equal((await infer(token, { "x-pearl-model": "grok-4.7" })).status, 401);
  assert.equal((await infer(token, {}, "grok-4.7")).status, 401);
  assert.equal((await infer(token, {}, "auto", "https://other.test")).status, 401);
  assert.equal((await infer(token, { authorization: "Bearer a" })).status, 401);
  assert.equal(gateway.mock.callCount(), 0);
  const other = await (await issue("Bearer b")).json();
  assert.ok(other.expiresAt <= Date.now() / 1000 + 121);
  assert.equal((await revoke(other.token)).status, 204);
  const ok = await infer(token);
  assert.equal(ok.status, 200);
  await ok.text();
  assert.equal(usage[0].userId, "a");
  assert.equal(usage[0].costUsd, 0.04);
  assert.equal(usage[0].reservationId, "hold");

  const replacement = await (await issue()).json();
  assert.equal((await infer(token)).status, 401);
  assert.equal((await revoke(token)).status, 204);
  await pool.query("update desktop_run_grant set expires_at = now() - interval '1 second'");
  const expired = await infer(replacement.token);
  assert.equal(expired.status, 401);
  assert.equal((await expired.json()).error.code, "desktop_grant_expired");
  const fresh = await (await issue()).json();
  assert.equal((await revoke(fresh.token)).status, 204);
  assert.equal((await infer(fresh.token)).status, 401);
  const last = await (await issue()).json();
  await pool.query(`delete from "session" where id = 'login-a'`);
  assert.equal((await infer(last.token)).status, 401);
  assert.equal(gateway.mock.callCount(), 1);
});
