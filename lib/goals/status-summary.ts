import { createHash } from "node:crypto";

import { gateway } from "@ai-sdk/gateway";
import { generateText, Output } from "ai";
import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";

import {
  getGoal,
  type ProjectGoalDto,
} from "@/lib/db/project-goals";
import {
  listGoalUpdates,
  type ProjectUpdateDto,
} from "@/lib/db/project-updates";
import type { GoalProgressStatus } from "@/lib/db/schema";
import { canRunOptionalAi } from "@/lib/optional-ai";

const UPDATE_CAP = 15;
const OVERVIEW_MAX = 320;
const EMPTY_OVERVIEW =
  "No activity yet. Post an update to track how this goal is going.";

const overviewSchema = z.object({
  overview: z.string(),
});

export type GoalStatusSummary = {
  readonly progressStatus: GoalProgressStatus | null;
  readonly overview: string;
};

type GoalStatusContextPack = {
  readonly title: string;
  readonly targetDate: string | null;
  readonly notes: string | null;
  readonly progressStatus: GoalProgressStatus | null;
  readonly updates: readonly {
    readonly createdAt: string;
    readonly body: string;
    readonly progressStatus: GoalProgressStatus | null;
  }[];
};

function aiConfigured() {
  return Boolean(
    process.env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim() ||
      process.env.VERCEL === "1",
  );
}

function sanitizeOverview(value: string): string {
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (!trimmed) return EMPTY_OVERVIEW;
  if (trimmed.length <= OVERVIEW_MAX) return trimmed;
  return `${trimmed.slice(0, OVERVIEW_MAX - 1).trimEnd()}…`;
}

function buildPack(
  goal: ProjectGoalDto,
  updates: readonly ProjectUpdateDto[],
): GoalStatusContextPack {
  return {
    title: goal.title,
    targetDate: goal.targetDate,
    notes: goal.notes,
    progressStatus: goal.progressStatus,
    updates: updates.slice(0, UPDATE_CAP).map((row) => ({
      createdAt: row.createdAt,
      body: row.body,
      progressStatus: row.progressStatus,
    })),
  };
}

function fingerprintPack(
  goal: ProjectGoalDto,
  pack: GoalStatusContextPack,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        updatedAt: goal.updatedAt,
        progressStatus: pack.progressStatus,
        title: pack.title,
        targetDate: pack.targetDate,
        notes: pack.notes,
        updates: pack.updates,
      }),
    )
    .digest("hex");
}

function formatPack(pack: GoalStatusContextPack): string {
  const lines = [
    `Title: ${pack.title}`,
    `Target date: ${pack.targetDate ?? "none"}`,
    `Latest progress status: ${pack.progressStatus ?? "none"}`,
    `What done looks like: ${pack.notes?.trim() || "none"}`,
    "Recent updates (newest first):",
  ];
  for (const update of pack.updates) {
    const status = update.progressStatus ?? "none";
    lines.push(
      `- ${update.createdAt.slice(0, 10)} [${status}]: ${update.body}`,
    );
  }
  return lines.join("\n");
}

async function generateOverviewWithLlm(
  pack: GoalStatusContextPack,
): Promise<string | null> {
  try {
    const result = await generateText({
      model: gateway("openai/gpt-5-mini"),
      output: Output.object({ schema: overviewSchema }),
      prompt: `You write a brief progress overview for a personal goal tracker.

Return one object with:
- overview: 1–2 short sentences summarizing recent activity and momentum.

Rules:
- Use ONLY the context below. Do not invent work, dates, people, or outcomes.
- Prefer concrete progress and blockers mentioned in updates.
- Do not mention that you are an AI or that this is a summary.
- Do not restate the goal title unless needed for clarity.
- Keep it under 240 characters when possible.

Context:
${formatPack(pack)}`,
    });

    const overview = result.output?.overview.trim();
    return overview ? sanitizeOverview(overview) : null;
  } catch {
    return null;
  }
}

export function goalStatusSummaryTag(userId: string, goalId: string) {
  return `goal-status:${userId}:${goalId}`;
}

async function cachedOverview(
  userId: string,
  goalId: string,
  fingerprint: string,
  pack: GoalStatusContextPack,
): Promise<string | null> {
  "use cache: remote";
  cacheTag(goalStatusSummaryTag(userId, goalId));
  // userId + goalId + fingerprint key the remote cache entry.
  void fingerprint;
  if (!aiConfigured() || !(await canRunOptionalAi(userId))) {
    cacheLife("seconds");
    return null;
  }
  cacheLife("hours");
  return generateOverviewWithLlm(pack);
}

/** Stored progress and an overview, falling back to the latest actual update. */
export async function getGoalStatusSummary(
  userId: string,
  goalId: string,
  preloaded?: {
    readonly goal?: ProjectGoalDto | null;
    readonly updates?: readonly ProjectUpdateDto[];
  },
): Promise<GoalStatusSummary | null> {
  const goal = preloaded?.goal ?? (await getGoal(userId, goalId));
  if (!goal) return null;

  const updates =
    preloaded?.updates ?? (await listGoalUpdates(userId, goalId));
  const pack = buildPack(goal, updates);

  if (pack.updates.length === 0) {
    return {
      progressStatus: goal.progressStatus,
      overview: EMPTY_OVERVIEW,
    };
  }

  const fingerprint = fingerprintPack(goal, pack);
  const overview = await cachedOverview(userId, goalId, fingerprint, pack);
  return {
    progressStatus: goal.progressStatus,
    overview:
      overview ?? sanitizeOverview(`Latest update: ${pack.updates[0]!.body}`),
  };
}
