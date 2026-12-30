import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { ONBOARDING_STEPS, parseOnboardingPatch, pendingOnboardingState } from "../lib/onboarding/catalog.ts";
import { characterSeed, defaultCharacter, type Character } from "../lib/pearl-character/config.ts";
import { createCharacterSync } from "../lib/pearl-character/sync.ts";

const custom: Character = { ...defaultCharacter, color: "sage", glasses: true };

test("the API documents a full character, private responses and resumable onboarding", async () => {
  const { paths } = JSON.parse(await readFile("lib/api-docs/openapi.generated.json", "utf8"));
  const { get, post } = paths["/api/pearl-character"];
  const config = post.requestBody.content["application/json"].schema;
  assert.deepEqual(config.required.sort(), Object.keys(defaultCharacter).sort());
  assert.equal(config.additionalProperties, false);
  for (const operation of [get, post]) {
    const response = operation.responses[200];
    assert.equal(response.headers["Cache-Control"].schema.const, "private, no-store");
    assert.deepEqual(response.content["application/json"].schema.properties.character.properties, config.properties);
  }
  const onboarding = paths["/api/onboarding"].patch.requestBody.content["application/json"].schema;
  assert.deepEqual(onboarding.properties.currentStep.enum, ONBOARDING_STEPS);
  const patch = parseOnboardingPatch({ ...pendingOnboardingState(), currentStep: "character" });
  assert.equal(patch.currentStep, "character");
});

test("account sync ignores stale reads, orders saves and retains the last confirmed character on failure", async () => {
  const requests: { init: RequestInit; resolve: (response: Response) => void }[] = [];
  const store = createCharacterSync("alice", (path, init) => {
    assert.equal(path, "/api/pearl-character");
    assert.equal(new Headers(init.headers).get("X-Pearl-Account-Id"), "alice");
    return new Promise((resolve) => requests.push({ init, resolve }));
  });
  const stop = store.subscribe(() => {});
  const { save, refresh, seed } = store.getSnapshot();
  assert.equal(seed, characterSeed("alice"));
  assert.equal(requests[0].init.method, "GET");
  const first = save(custom);
  const second = save(defaultCharacter);
  refresh();
  assert.equal(requests.length, 2);
  assert.equal(requests[0].init.signal?.aborted, true);
  assert.equal(requests[1].init.method, "POST");
  assert.deepEqual(JSON.parse(String(requests[1].init.body)), custom);
  requests[1].resolve(Response.json({ character: custom }));
  assert.equal(await first, true);
  requests[0].resolve(Response.json({ character: defaultCharacter }));
  requests[2].resolve(Response.json({ error: "unavailable" }, { status: 500 }));
  assert.equal(await second, false);
  assert.deepEqual(store.getSnapshot().character, custom);
  assert.ok(store.getSnapshot().error);
  refresh();
  requests[3].resolve(Response.json({ character: defaultCharacter }));
  await setImmediate();
  assert.equal(store.getSnapshot().error, null);
  assert.deepEqual(store.getSnapshot().character, defaultCharacter);
  stop();
});

test("signed-out and retired providers cannot read, save or publish to a new account", async () => {
  const pending = Promise.withResolvers<Response>();
  const alice = createCharacterSync("alice", () => pending.promise);
  const stop = alice.subscribe(() => assert.fail("published after sign-out"));
  const saving = alice.getSnapshot().save(custom);
  const queued = alice.getSnapshot().save(custom);
  stop();
  const guest = createCharacterSync(null, () => assert.fail("signed-out request"));
  const unsubscribe = guest.subscribe(() => {});
  assert.equal(guest.getSnapshot().loading, false);
  assert.equal(await guest.getSnapshot().save(custom), false);
  unsubscribe();
  const bob = createCharacterSync("bob", async () => Response.json({ character: defaultCharacter }));
  const done = bob.subscribe(() => {});
  pending.resolve(Response.json({ character: custom }));
  assert.deepEqual(await Promise.all([saving, queued]), [false, false]);
  assert.equal(await alice.getSnapshot().save(custom), false);
  assert.equal(bob.getSnapshot().seed, characterSeed("bob"));
  assert.deepEqual(bob.getSnapshot().character, defaultCharacter);
  done();
});

// PEARL_TEST_CHARACTER_PG=1 node --experimental-test-module-mocks \
//   --import ./scripts/register-at-alias.mjs --test tests/pearl-character-account.test.ts
test("private Postgres: onboarding migration, validated viewer-only upserts and deletion cascade", {
  skip: process.env.PEARL_TEST_CHARACTER_PG !== "1",
}, async (t) => {
  const { chatPostgres } = await import("./fixtures/chat-postgres.ts");
  const pool = await chatPostgres(t);
  await pool.query(`
    CREATE TABLE "user" (id text PRIMARY KEY);
    INSERT INTO "user" VALUES ('alice'), ('bob');
    CREATE TABLE user_onboarding (current_step text NOT NULL
      CONSTRAINT user_onboarding_current_step_check CHECK (current_step IN ('name', 'done')));
    INSERT INTO user_onboarding VALUES ('done');
  `);
  await pool.query(await readFile("lib/db/migrations/0112_pearl_character.sql", "utf8"));
  for (const step of ONBOARDING_STEPS) {
    await pool.query("INSERT INTO user_onboarding VALUES ($1)", [step]);
  }
  const client = await pool.connect();
  try {
    await assert.rejects(client.query("INSERT INTO user_onboarding VALUES ('other')"), { code: "23514" });
  } finally {
    client.release();
  }

  t.mock.module("../lib/db/issues.ts", { exports: { ensureUserForPrincipal: async () => {} } });
  t.mock.module("../lib/setup.ts", { exports: {
    getSetupStatus: () => ({ storageMode: "database" }),
  } });
  t.mock.module("../lib/session.ts", { exports: {
    getServerViewer: (_: unknown, headers: Headers) => {
      const id = headers.get("authorization");
      return id && { id, name: id, email: `${id}@example.org`, isAnonymous: id === "guest" };
    },
  } });
  const { GET, POST } = await import("../app/api/pearl-character/route.ts");
  async function call(id: string, status: number, body?: unknown, expected?: string) {
    const method = body === undefined ? "GET" : "POST";
    const request = new Request("http://localhost/api/pearl-character", {
      method,
      headers: {
        authorization: id,
        ...(expected && { "X-Pearl-Account-Id": expected }),
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    const response = await (method === "GET" ? GET : POST)(request);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    return response.json();
  }
  await call("", 401);
  await call("guest", 401, custom);
  assert.deepEqual(await call("alice", 200), { character: defaultCharacter });
  for (const invalid of ["{", { color: "sage" }, { ...custom, userId: "bob" },
    { ...custom, headwear: "unknown" }, { ...custom, version: 2 }]) {
    await call("alice", 400, invalid);
  }
  assert.equal((await pool.query("SELECT * FROM user_pearl_character")).rowCount, 0);
  assert.deepEqual(await call("alice", 200, custom), { character: custom });
  await call("bob", 409, custom, "alice");
  await call("bob", 409, undefined, "alice");
  assert.deepEqual(await call("bob", 200), { character: defaultCharacter });
  await call("bob", 200, { ...custom, color: "sky" });
  const cowboy = { ...custom, headwear: "cowboy" };
  await call("alice", 200, { ...cowboy, roundness: 0, asymmetry: 80 }, "alice");
  assert.deepEqual(await call("alice", 200), { character: cowboy });
  assert.deepEqual(await call("bob", 200), { character: { ...custom, color: "sky" } });
  await pool.query(`DELETE FROM "user" WHERE id = 'alice'`);
  assert.deepEqual((await pool.query("SELECT user_id FROM user_pearl_character")).rows, [{ user_id: "bob" }]);
});
