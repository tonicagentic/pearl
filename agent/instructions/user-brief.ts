import { defineDynamic, defineInstructions } from "eve/instructions";
import { and, asc, desc, eq, isNull, lte, or } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { area, issue, project, projectGoal, userProfile } from "@/lib/db/schema";
import { todayIso } from "@/lib/issues";

import { latestUserTextFromMessages } from "../lib/lane-tools.ts";
import { principalUserId } from "../lib/principal.ts";
import { briefTopics, indexLines } from "./lib/brief.ts";

const CAP = 5;

async function goalIndex(userId: string) {
  const rows = await db
    .select({
      title: projectGoal.title,
      target: projectGoal.targetDate,
      name: project.name,
    })
    .from(projectGoal)
    .leftJoin(
      project,
      and(eq(projectGoal.projectId, project.id), eq(project.userId, userId)),
    )
    .where(and(eq(projectGoal.userId, userId), eq(projectGoal.status, "active")))
    .orderBy(asc(projectGoal.targetDate), desc(projectGoal.updatedAt))
    .limit(CAP + 1);
  return indexLines(
    rows.map(({ title, target, name }) => {
      const bits = [title, target && `target ${target}`, name].filter(Boolean);
      return `- Goal: ${bits.join(" · ")}`;
    }),
    CAP,
    "More active goals: list_goals.",
  );
}

async function issueIndex(userId: string, now: Date) {
  const rows = await db
    .select({ title: issue.title, name: area.name })
    .from(issue)
    .innerJoin(area, and(eq(issue.areaId, area.id), eq(area.userId, userId)))
    .where(
      and(
        eq(issue.userId, userId),
        eq(issue.status, "open"),
        or(isNull(issue.reviewDate), lte(issue.reviewDate, todayIso(now))),
      ),
    )
    .orderBy(asc(issue.dueDate), asc(issue.createdAt))
    .limit(CAP + 1);
  return indexLines(
    rows.map(({ title, name }) => `- Issue: ${title} · ${name}`),
    CAP,
    "More open issues: list_issues.",
  );
}

async function profileIndex(userId: string) {
  // No health data or encrypted fields in the prefill.
  const [row] = await db
    .select({
      name: userProfile.displayName,
      home: userProfile.primaryResidence,
      plan: userProfile.planPreferences,
    })
    .from(userProfile)
    .where(eq(userProfile.userId, userId))
    .limit(1);
  if (!row) return [];
  const fields = Object.entries(row).flatMap(([key, value]) =>
    value ? [`- ${key}: ${value}`] : [],
  );
  return indexLines(fields, 3, "Full profile: get_profile.", 500);
}

export default defineDynamic(async (ctx) => {
  const principal = ctx.session.auth.current;
  const userId = principalUserId(principal);
  if (!userId) return null;
  const topics = briefTopics(latestUserTextFromMessages(await ctx.messages()));
  const key = [userId, ctx.turn?.id ?? null];
  // Independent keys: steering from goals to issues must not reuse the wrong
  // index. A failed optional lookup is not evidence of an empty workspace.
  const sections = await Promise.all([
    topics.profile && principal?.principalType === "user"
      ? ctx.memo(["profile", ...key], () => profileIndex(userId).catch(() => []))
      : [],
    topics.goals
      ? ctx.memo(["goals", ...key], () => goalIndex(userId).catch(() => []))
      : [],
    topics.issues
      ? ctx.memo(["issues", ...key], () => issueIndex(userId, ctx.now).catch(() => []))
      : [],
  ]);
  const lines = sections.flat();
  if (!lines.length) return null;
  return defineInstructions({
    role: "system",
    content: [
      "User brief at turn start (partial; prefer fresh tool results):",
      ...lines,
    ].join("\n"),
  });
});
