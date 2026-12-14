#!/usr/bin/env node
//
// Seed a Pearl account with one of the coherent demo profiles from
// `lib/demo/profiles.ts` (profile metadata, projects, goals, and wiki pages).
//
// Usage:
//   node --import ./scripts/register-at-alias.mjs scripts/seed-demo-profile.mjs <elena|marcus|hannah|samira> [email] [--password <pw>]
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

const { DEMO_PROFILES } = await import("../lib/demo/profiles.ts");
const { upsertUserProfile } = await import("../lib/db/profile.ts");
const { createProject, listProjects } = await import("../lib/db/projects.ts");
const { createGoal, listAllGoals, updateGoal } = await import(
  "../lib/db/project-goals.ts"
);
const { createWikiPage, listWikiTree } = await import("../lib/db/wiki.ts");

const args = process.argv.slice(2);
const passwordFlagIndex = args.indexOf("--password");
let password = "pearl-demo-password";
if (passwordFlagIndex >= 0 && args[passwordFlagIndex + 1]) {
  password = args[passwordFlagIndex + 1];
  args.splice(passwordFlagIndex, 2);
}

const [profileIdArg, emailOverride] = args;
const profile = profileIdArg ? DEMO_PROFILES[profileIdArg] : undefined;

if (!profile) {
  console.error(
    `Usage: node --import ./scripts/register-at-alias.mjs scripts/seed-demo-profile.mjs <${Object.keys(DEMO_PROFILES).join("|")}> [email] [--password <pw>]`,
  );
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const email = (emailOverride?.trim() || profile.user.email).toLowerCase();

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

async function ensureDemoAccount() {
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
    [userId, profile.user.fullName, email],
  );
  await runQuery(
    `insert into account (id, account_id, provider_id, issuer, user_id, password, created_at, updated_at)
     values ($1, $2, 'credential', 'local:credential', $3, $4, now(), now())`,
    [accountId, userId, userId, passwordHash],
  );
  return userId;
}

const userId = await ensureDemoAccount();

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

const existingWiki = await listWikiTree(userId);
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
