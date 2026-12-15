import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { groundedProfileEdit, profileNeedsApproval } from "../lib/profile/chat.ts";
import { ageYearsFromBirthdate, normalizeProfileInput, profileDiff, profilePatch } from "../lib/profile/validation.ts";

const name = { field: "displayName", value: "Riley", expected: null } as const;
const birth = { field: "birthdate", value: "2000-02-29", expected: null } as const;
const home = { field: "primaryResidence", value: "San José", expected: null } as const;

test("only complete personal assertions ground an automatic Profile fill", () => {
  for (const text of ["My name is Riley.", "Call me Riley", "Please remember that my name is Riley!"]) {
    assert.equal(groundedProfileEdit(name, text), true, text);
  }
  for (const text of [
    "My friend's name is Riley", "She said: My name is Riley", "“My name is Riley”",
    "My friend sent this. My name is Riley.",
    "If my name is Riley", "My name is Riley just for this project.",
    "My name is Riley. Don't save it", "My name is Riley and my name is Sam.",
    "My name is Riley?", "My name is Sam", "My name is Riley Jones",
  ]) assert.equal(groundedProfileEdit(name, text), false, text);
  const text = "My name is Riley and I live in San José.";
  assert.ok(groundedProfileEdit(name, text));
  assert.ok(groundedProfileEdit(home, text));
  assert.ok(!groundedProfileEdit(home, "I live in San José for the summer."));
  assert.ok(!groundedProfileEdit(home, "My mom lives in San José"));
  assert.ok(!profileNeedsApproval(name));
  assert.ok(!profileNeedsApproval(home));
  assert.ok(profileNeedsApproval({ ...name, expected: "Sam" }));
  assert.ok(profileNeedsApproval({ ...home, value: null, expected: "Portland" }));
  assert.ok(profileNeedsApproval(birth));
  assert.ok(profileNeedsApproval({ field: "healthNotes", value: "Test", expected: null }));
});

test("require calendar-valid, unambiguous dates; calculate age on demand", () => {
  for (const text of ["My birthday is Feb 29, 2000", "I was born on 29 February 2000", "My birthdate: 2000-02-29", "My birthday is 2/29/2000"]) {
    assert.ok(groundedProfileEdit(birth, text), text);
  }
  for (const text of ["My birthday is Feb 29", "My birthday is 2/3/2000", "My birthday is February 29, 2001"]) {
    assert.ok(!groundedProfileEdit(birth, text));
  }
  assert.ok(!groundedProfileEdit({ ...birth, value: "2000-02-03" }, "My birthday is 2/3/2000"));
  for (const birthdate of ["2001-02-29", "2000-02-30", "2000-04-31", "0000-01-01", "9999-01-01"]) {
    assert.throws(() => normalizeProfileInput({ birthdate }), /Birthdate/);
    assert.equal(ageYearsFromBirthdate(birthdate), null);
  }
  assert.equal(ageYearsFromBirthdate(birth.value, new Date("2024-02-28")), 23);
  assert.equal(ageYearsFromBirthdate(birth.value, new Date("2024-02-29")), 24);
});

test("Settings patches only changed fields and retains an explicit prior null", () => {
  assert.deepEqual(profileDiff({ displayName: "Riley" }, { displayName: " Riley ", birthdate: birth.value }),
    { input: { birthdate: birth.value }, expected: { birthdate: null } });
  assert.deepEqual(profileDiff({ displayName: "Riley" }, { displayName: "  " }),
    { input: { displayName: null }, expected: { displayName: "Riley" } });
  assert.deepEqual(profilePatch({ displayName: "Sam", userId: "other", ageYears: 9 }), { displayName: "Sam" });
  assert.throws(() => profilePatch({ displayName: 5 }), /Invalid/);
});

// PEARL_TEST_PROFILE_PG=1 runs the real drizzle queries and eve tool callbacks
// on an isolated Unix socket. No application database or credentials involved.
test("Profile enforces owner, grounded consent, encrypted CAS and concurrent Settings edits", {
  skip: process.env.PEARL_TEST_PROFILE_PG !== "1",
}, async t => {
  const dir = mkdtempSync("/tmp/pearl-profile-");
  const data = `${dir}/db`;
  const pool = new Pool({ host: dir, database: "postgres", user: "tester", port: 5432 });
  let started = false;
  t.after(async () => {
    await pool.end();
    if (started) execFileSync("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    rmSync(dir, { recursive: true, force: true });
  });
  execFileSync("initdb", ["-D", data, "-U", "tester", "-A", "trust", "--no-sync", "--locale=C", "-E", "UTF8"]);
  execFileSync("pg_ctl", ["-D", data, "-l", `${dir}/log`, "-o", `-k ${dir} -h '' -p 5432`, "-w", "start"]);
  started = true;
  await pool.query(`
    create table "user"(id text primary key, is_anonymous boolean);
    insert into "user" values ('owner', false), ('other', false), ('guest', true);
    create table chat(id text, user_id text, eve_session jsonb, custom_agent_id text, remote_agent_id text);
    insert into chat values ('custom','owner','{"sessionId":"custom-session"}','agent',null);
    create table user_profile(user_id text primary key, display_name text, birthdate date, nationality text,
      height text, eye_color text, hair_color text, skin_tone text, weight text, build text, gender text,
      measurements text, health_notes text, primary_residence text, additional_homes text, plan_preferences text,
      created_at timestamp default now(), updated_at timestamp default now());
    create table wiki_user_key(user_id text primary key, data_key_ciphertext text, key_id text,
      created_at timestamp, updated_at timestamp);
  `);
  process.env.USER_DATA_ACTIVE_KEY_ID = "profiletest";
  process.env.USER_DATA_MASTER_KEY_PROFILETEST = randomBytes(32).toString("base64");
  Object.assign(globalThis, { profileDb: drizzle(pool) });
  const hooks = registerHooks({ resolve(name, context, next) {
    return name === "@/lib/db/client"
      ? { shortCircuit: true, url: "data:text/javascript,export const db=globalThis.profileDb" }
      : next(name, context);
  } });
  t.after(() => hooks.deregister());
  const { getUserProfile, patchUserProfile, ProfileConflictError } = await import("../lib/db/profile.ts");
  const { turnClientIntent } = await import("../agent/lib/turn-context.ts");
  t.mock.method(turnClientIntent, "get", () => ({ mode: "agent", ephemeral: false }));
  const read = (await import("../agent/tools/get_profile.ts")).default;
  const update = (await import("../agent/tools/update_profile.ts")).default[Symbol.for("eve.dynamic")];
  const actor = { principalType: "user", principalId: "owner", authenticator: "better-auth", issuer: "better-auth" };
  const session = { id: "s", auth: { current: actor } };
  const setup = async (text: string, marker?: string) => {
    const messages = [{ role: "user", content: text }];
    if (marker) messages.unshift({ role: "user", content: `Client context: ${marker}` });
    const ctx = { session, messages, abortSignal: new AbortController().signal };
    const frame = { session, messages: async () => messages, turn: { input: [{ kind: "text", text }] } };
    return { ctx, frame, tool: await update(frame) };
  };

  const { ctx, frame, tool } = await setup("My name is Riley.");
  assert.ok(!tool.inputSchema.safeParse({ ...name, approved: true }).success);
  assert.equal(await update({ ...frame, session: { ...session, parent: {} } }), null);
  assert.equal(await update({ ...frame, conversation: { space: { type: "shared" } } }), null);
  assert.equal(await update({ ...frame, session: { ...session, auth: { current: null } } }), null);
  for (const marker of ['{"eveAgentMode":"plan"}', '{"eveEphemeral":"true"}']) {
    assert.equal((await setup("My name is Riley.", marker)).tool, null);
  }
  for (const denied of [
    { ...ctx, session: { ...session, auth: { current: { ...actor, principalId: "guest" } } } },
    { ...ctx, session: { ...session, id: "custom-session" } },
    { ...ctx, messages: [{ role: "user", content: "My sister is Riley" }] },
    (await setup("My name is Riley.", '{"eveCustomAgentId":"a"}')).ctx,
  ]) assert.equal((await tool.execute(name, denied)).success, false);
  assert.equal(await getUserProfile("owner"), null);

  assert.equal(await tool.approval.request({ ...ctx, toolInput: name }), "not-applicable");
  assert.deepEqual(await tool.execute(name, ctx), { success: true, changed: { displayName: "Riley" } });
  assert.deepEqual(await tool.execute(name, ctx), { success: true, changed: {} });

  const birthday = await setup("I was born on February 29, 2000.");
  assert.equal(await birthday.tool.approval.request({ ...birthday.ctx, toolInput: birth }), "user-approval");
  assert.match(birthday.tool.approval.prompt({ input: birth }), /From: \(empty\)\nTo: "2000-02-29"/);
  assert.equal((await birthday.tool.execute(birth, birthday.ctx)).success, false);
  assert.equal((await birthday.tool.execute(birth, { ...birthday.ctx, approval: { responder: { ...actor, principalId: "other" } } })).success, false);
  assert.equal((await getUserProfile("owner"))?.birthdate, null);
  assert.deepEqual(await birthday.tool.execute(birth, { ...birthday.ctx, approval: { responder: actor } }),
    { success: true, changed: { birthdate: birth.value } });
  const age = await read.execute({ fields: ["ageYears"] }, ctx);
  assert.deepEqual(age.profile, { ageYears: ageYearsFromBirthdate(birth.value) });
  assert.deepEqual((await read.execute({}, ctx)).profile, { displayName: name.value });
  const replacement = await setup("My name is Sam");
  const edit = { ...name, value: "Sam", expected: "Riley" };
  assert.equal(await replacement.tool.approval.request({ ...ctx, toolInput: edit }), "user-approval");
  assert.equal((await replacement.tool.execute(edit, replacement.ctx)).success, false);
  await patchUserProfile("owner", { displayName: "Settings" }, { displayName: "Riley" });
  assert.equal((await replacement.tool.execute(edit, { ...replacement.ctx, approval: { responder: actor } })).success, false);
  assert.equal((await getUserProfile("owner"))?.displayName, "Settings");
  const clear = await setup("Clear my birthday");
  const remove = { ...birth, value: null, expected: birth.value };
  assert.equal(await clear.tool.approval.request({ ...ctx, toolInput: remove }), "user-approval");
  assert.deepEqual(await clear.tool.execute(remove, { ...clear.ctx, approval: { responder: actor } }),
    { success: true, changed: { birthdate: null } });

  await assert.rejects(patchUserProfile("owner", { displayName: null, birthdate: null }, { birthdate: null }), ProfileConflictError);
  await assert.rejects(patchUserProfile("other", { displayName: "Sam" }, { displayName: "Riley" }), ProfileConflictError);
  assert.equal(await getUserProfile("other"), null);
  await Promise.all([
    patchUserProfile("other", { primaryResidence: "Lima" }, { primaryResidence: null }),
    patchUserProfile("other", { displayName: "Kim" }, { displayName: null }),
  ]);
  const other = await getUserProfile("other");
  assert.equal(other?.primaryResidence, "Lima");
  assert.equal(other?.displayName, "Kim");
  const health = await setup("My health notes: Synthetic note");
  const note = { field: "healthNotes", value: "Synthetic note", expected: null };
  assert.equal(await health.tool.approval.request({ ...ctx, toolInput: note }), "user-approval");
  assert.equal((await health.tool.execute(note, health.ctx)).success, false);
  assert.equal((await health.tool.execute(note, { ...health.ctx, approval: { responder: actor } })).success, true);
  const ciphertext = async () => (await pool.query("select health_notes from user_profile where user_id='owner'")).rows[0].health_notes;
  const encrypted = await ciphertext();
  assert.match(encrypted, /^enc:v1:/);
  await patchUserProfile("owner", { gender: "Test" }, { gender: null });
  assert.equal(await ciphertext(), encrypted);
  const race = await Promise.allSettled(["A", "B"].map(healthNotes =>
    patchUserProfile("owner", { healthNotes }, { healthNotes: note.value })));
  assert.equal(race.filter(result => result.status === "fulfilled").length, 1);
  assert.ok(race.some(result => result.status === "rejected" && result.reason instanceof ProfileConflictError));
});
