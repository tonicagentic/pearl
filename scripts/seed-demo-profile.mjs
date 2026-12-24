#!/usr/bin/env node
//
// Seed a Pearl account with one of the coherent demo profiles from
// `lib/demo/profiles.ts`. New demo-account fixtures seed every core loop.
//
// Usage:
//   node --import ./scripts/register-at-alias.mjs --experimental-strip-types scripts/seed-demo-profile.mjs <profile-id|all> [email] [--password <pw>] [--allow-remote]
//
// Examples:
//   node --import ./scripts/register-at-alias.mjs scripts/seed-demo-profile.mjs elena
//   node --import ./scripts/register-at-alias.mjs scripts/seed-demo-profile.mjs marcus marcus.local@pearl.test --password demo-pass-123
//
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { neon } from "@neondatabase/serverless";
import { hashPassword } from "better-auth/crypto";

for (const envFile of [".env.development.local", ".env.local"]) {
  try {
    for (const line of readFileSync(envFile, "utf8").split("\n")) {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      const key = match?.[1];
      const value = match?.[2]?.replace(/^["']|["']$/g, "") ?? "";
      if (key && value && !(key in process.env)) {
        process.env[key] = value;
      }
    }
  } catch {
    // Missing env file is fine.
  }
}

const {
  DEMO_ACCOUNT_FIXTURES,
  DEMO_ACCOUNT_LIST,
  DEMO_PROFILES,
} = await import("../lib/demo/profiles.ts");
const { seedDemoAccount } = await import("../lib/demo/seed-account.ts");
const { upsertUserProfile } = await import("../lib/db/profile.ts");
const { createProject, listProjects } = await import("../lib/db/projects.ts");
const { createGoal, listAllGoals, updateGoal } = await import(
  "../lib/db/project-goals.ts"
);
const { createWikiPage, listWikiPages } = await import("../lib/db/wiki.ts");

const args = process.argv.slice(2);
const allowRemoteIndex = args.indexOf("--allow-remote");
const allowRemote = allowRemoteIndex >= 0;
if (allowRemote) args.splice(allowRemoteIndex, 1);
const dryRunIndex = args.indexOf("--dry-run");
const dryRun = dryRunIndex >= 0;
if (dryRun) args.splice(dryRunIndex, 1);
const passwordFlagIndex = args.indexOf("--password");
let password = "pearl-demo-password";
if (passwordFlagIndex >= 0 && args[passwordFlagIndex + 1]) {
  password = args[passwordFlagIndex + 1];
  args.splice(passwordFlagIndex, 2);
}

const [profileIdArg, emailOverride] = args;
const legacyProfile = profileIdArg ? DEMO_PROFILES[profileIdArg] : undefined;
const accountFixture = profileIdArg
  ? DEMO_ACCOUNT_FIXTURES[profileIdArg]
  : undefined;

if (!legacyProfile && !accountFixture && profileIdArg !== "all") {
  console.error(
    `Usage: node --import ./scripts/register-at-alias.mjs --experimental-strip-types scripts/seed-demo-profile.mjs <all|${[...Object.keys(DEMO_ACCOUNT_FIXTURES), ...Object.keys(DEMO_PROFILES)].join("|")}> [email] [--password <pw>] [--allow-remote] [--dry-run]`,
  );
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

function isLocalDatabaseUrl(url) {
  try {
    return ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

async function runQuery(text, params) {
  if (isLocalDatabaseUrl(databaseUrl)) {
    const pool = new pg.Pool({ connectionString: databaseUrl });
    try {
      const res = await pool.query(text, params);
      return res.rows;
    } finally {
      await pool.end();
    }
  }
  const sql = neon(databaseUrl);
  return sql.query(text, params);
}

if (!isLocalDatabaseUrl(databaseUrl) && !allowRemote) {
  console.error(
    "Refusing to seed a remote DATABASE_URL without --allow-remote. Use an isolated branch and review the target first.",
  );
  process.exit(1);
}

async function ensureDemoAccount(profile, email) {
  const existing = await runQuery(
    'select id, email from "user" where email = $1 limit 1',
    [email],
  );
  if (existing.length > 0) {
    return existing[0].id;
  }
  const userId = randomUUID();
  const accountId = randomUUID();
  const passwordHash = await hashPassword(password);

  await runQuery(
    `insert into "user" (id, name, email, email_verified, created_at, updated_at)
     values ($1, $2, $3, true, now(), now())`,
    [userId, profile.fullName, email],
  );
  await runQuery(
    `insert into account (id, account_id, provider_id, issuer, user_id, password, created_at, updated_at)
     values ($1, $2, 'credential', 'local:credential', $3, $4, now(), now())`,
    [accountId, userId, userId, passwordHash],
  );
  return userId;
}

async function seedCanonicalAccount(fixture, override) {
  const email = (override?.trim() || fixture.identity.email).toLowerCase();
  if (dryRun) {
    console.log(
      `[dry-run] ${fixture.id}: ${fixture.identity.displayName} <${email}> — ${fixture.goals.length} goals, ${fixture.issues.length + 1} tasks, 2 chats`,
    );
    return;
  }
  const userId = await ensureDemoAccount(
    { fullName: fixture.identity.displayName },
    email,
  );
  const summary = await seedDemoAccount(userId, fixture, {
    allowRemoteFinance: allowRemote,
  });
  console.log(
    `Seeded "${fixture.id}" (${fixture.identity.displayName}) -> ${email} (${userId})`,
  );
  console.log(
    `  Goals ${summary.goals}, Tasks ${summary.issues}, Chats ${summary.chats}, Memory ${summary.memories}, Automations ${summary.automations}, Responsibilities ${summary.responsibilities}, Wiki ${summary.wikiPages}, Finance ${summary.finance}`,
  );
}

if (profileIdArg === "all") {
  if (emailOverride) {
    console.error("An email override cannot be used with the all target.");
    process.exit(1);
  }
  for (const fixture of DEMO_ACCOUNT_LIST) {
    await seedCanonicalAccount(fixture);
  }
  process.exit(0);
}

if (accountFixture) {
  await seedCanonicalAccount(accountFixture, emailOverride);
  process.exit(0);
}

const profile = legacyProfile;
const email = (emailOverride?.trim() || profile.user.email).toLowerCase();
if (dryRun) {
  console.log(
    `[dry-run] ${profile.id}: ${profile.user.fullName} <${email}> — ${profile.projects.length} projects, ${profile.goals.length} goals, ${profile.wikiPages.length} wiki pages`,
  );
  process.exit(0);
}
const userId = await ensureDemoAccount(
  { fullName: profile.user.fullName },
  email,
);

await upsertUserProfile(userId, {
  displayName: profile.user.fullName,
  primaryResidence: profile.user.primaryResidence,
  planPreferences: profile.user.planPreferences || null,
  healthNotes: profile.user.healthNotes ?? null,
});

const existingProjects = await listProjects(userId);
const projectIdBySpecId = new Map();
for (const spec of profile.projects) {
  const found = existingProjects.find((p) => p.name === spec.name);
  if (found) {
    projectIdBySpecId.set(spec.id, found.id);
    continue;
  }
  const created = await createProject(userId, {
    name: spec.name,
    instructions: spec.instructions,
    iconKey: spec.iconKey,
    color: spec.color,
  });
  projectIdBySpecId.set(spec.id, created.id);
}

const existingGoals = await listAllGoals(userId);
let createdGoalCount = 0;
for (const spec of profile.goals) {
  if (existingGoals.some((g) => g.title === spec.title)) continue;
  const created = await createGoal(userId, {
    title: spec.title,
    projectId: spec.projectId ? (projectIdBySpecId.get(spec.projectId) ?? null) : null,
    targetDate: spec.targetDate,
    notes: spec.notes,
  });
  if (spec.status === "done") {
    await updateGoal(userId, created.id, { status: "done" });
  }
  createdGoalCount += 1;
}

const existingWiki = await listWikiPages(userId);
const existingWikiTitles = new Set(existingWiki.map((p) => p.title));
let createdWikiCount = 0;
for (const spec of profile.wikiPages) {
  if (existingWikiTitles.has(spec.title)) continue;
  await createWikiPage(userId, {
    title: spec.title,
    markdown: spec.markdown,
  });
  createdWikiCount += 1;
}

console.log(
  `Seeded demo profile "${profile.id}" (${profile.user.fullName}) -> ${email} (userId: ${userId})`,
);
console.log(
  `  Projects: ${projectIdBySpecId.size}, Goals added: ${createdGoalCount}, Wiki pages added: ${createdWikiCount}`,
);
