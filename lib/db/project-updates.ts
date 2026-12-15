import { and, desc, eq, sql } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { workspaceCreateId } from "@/lib/db/workspace-create-id";
import { getGoal } from "@/lib/db/project-goals";
import { getProject } from "@/lib/db/projects";
import {
  offlineCreate,
  project,
  projectGoal,
  projectUpdate,
  type GoalProgressStatus,
  type ProjectUpdate,
} from "@/lib/db/schema";

const MAX_BODY = 4_000;
const DEFAULT_FEED_LIMIT = 40;

const PROGRESS_STATUSES = new Set<GoalProgressStatus>([
  "on_track",
  "ahead",
  "behind",
  "at_risk",
]);

export type ProjectUpdateDto = {
  readonly id: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly goalId: string | null;
  readonly goalTitle: string | null;
  readonly body: string;
  readonly progressStatus: GoalProgressStatus | null;
  readonly createdAt: string;
  readonly parentVersions?: NonNullable<typeof offlineCreate.$inferSelect.parentVersions>;
};

function requireBody(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) throw new Error("An update needs some text.");
  if (trimmed.length > MAX_BODY) {
    throw new Error(`Updates must be ${MAX_BODY} characters or fewer.`);
  }
  return trimmed;
}

export function normalizeProgressStatus(
  value: unknown,
): GoalProgressStatus | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !PROGRESS_STATUSES.has(value as GoalProgressStatus)) {
    throw new Error(
      "progressStatus must be on_track, ahead, behind, or at_risk.",
    );
  }
  return value as GoalProgressStatus;
}

function toDto(
  row: ProjectUpdate,
  projectName: string | null = null,
  goalTitle: string | null = null,
): ProjectUpdateDto {
  return {
    id: row.id,
    projectId: row.projectId,
    projectName,
    goalId: row.goalId,
    goalTitle,
    body: row.body,
    progressStatus: row.progressStatus ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listRecentUpdates(
  userId: string,
  limit = DEFAULT_FEED_LIMIT,
): Promise<readonly ProjectUpdateDto[]> {
  const capped = Math.min(Math.max(limit, 1), 100);
  const rows = await db
    .select({
      update: projectUpdate,
      projectName: project.name,
      goalTitle: projectGoal.title,
    })
    .from(projectUpdate)
    .leftJoin(project, eq(projectUpdate.projectId, project.id))
    .leftJoin(projectGoal, eq(projectUpdate.goalId, projectGoal.id))
    .where(eq(projectUpdate.userId, userId))
    .orderBy(desc(projectUpdate.createdAt))
    .limit(capped);

  return rows.map((row) =>
    toDto(row.update, row.projectName ?? null, row.goalTitle ?? null),
  );
}

export async function listProjectUpdates(
  userId: string,
  projectId: string,
): Promise<readonly ProjectUpdateDto[]> {
  const owned = await getProject(userId, projectId);
  if (!owned) return [];

  const rows = await db
    .select({
      update: projectUpdate,
      goalTitle: projectGoal.title,
    })
    .from(projectUpdate)
    .leftJoin(projectGoal, eq(projectUpdate.goalId, projectGoal.id))
    .where(
      and(
        eq(projectUpdate.projectId, projectId),
        eq(projectUpdate.userId, userId),
      ),
    )
    .orderBy(desc(projectUpdate.createdAt));

  return rows.map((row) =>
    toDto(row.update, owned.name, row.goalTitle ?? null),
  );
}

export async function listGoalUpdates(
  userId: string,
  goalId: string,
): Promise<readonly ProjectUpdateDto[]> {
  const owned = await getGoal(userId, goalId);
  if (!owned) return [];

  const rows = await db
    .select({
      update: projectUpdate,
      projectName: project.name,
    })
    .from(projectUpdate)
    .leftJoin(project, eq(projectUpdate.projectId, project.id))
    .where(
      and(eq(projectUpdate.goalId, goalId), eq(projectUpdate.userId, userId)),
    )
    .orderBy(desc(projectUpdate.createdAt));

  return rows.map((row) =>
    toDto(row.update, row.projectName ?? null, owned.title),
  );
}

// Neon HTTP needs a single statement for the post, parent touches and receipt.
// Lock before reading the old timestamps: an intervening edit from another
// device must never be attributed to this post, even on a lost-response retry.
async function postActivityOnce(
  userId: string, id: string, projectId: string | null, goalId: string | null,
  body: string, progressStatus: GoalProgressStatus | null,
): Promise<ProjectUpdateDto | null> {
  await db.execute(sql`
    with locked_goal as (
      select id, project_id, updated_at from ${projectGoal}
      where user_id = ${userId} and id = ${goalId} for update
    ), locked_project as (
      select id, updated_at from ${project}
      where user_id = ${userId} and id = ${goalId ? sql`(select project_id from locked_goal)` : projectId}
      for update
    ), posted as (
      insert into ${projectUpdate} (id, user_id, project_id, goal_id, body, progress_status)
      select ${id}, ${userId}, (select id from locked_project), ${goalId}, ${body}, ${progressStatus}
      where exists (select 1 from ${goalId ? sql`locked_goal` : sql`locked_project`})
        and not exists (select 1 from ${offlineCreate}
          where user_id = ${userId} and resource = 'activity' and operation_key = ${id})
      on conflict (id) do nothing returning id
    ), touched_project as (
      update ${project} p set updated_at = now()
      from locked_project old, posted where p.id = old.id
      returning 'project:' || p.id as entity, old.updated_at as prior, p.updated_at as current_stamp
    ), touched_goal as (
      update ${projectGoal} g set progress_status = ${progressStatus}, updated_at = now()
      from locked_goal old, posted where g.id = old.id and ${progressStatus !== null}
      returning 'goal:' || g.id as entity, old.updated_at as prior, g.updated_at as current_stamp
    )
    insert into ${offlineCreate} (user_id, resource, operation_key, resource_id, parent_versions)
    select ${userId}, 'activity', id, id, (
      select jsonb_agg(jsonb_build_object(
        'entity', entity,
        'before', floor(extract(epoch from prior) * 1000),
        'after', floor(extract(epoch from current_stamp) * 1000)
      )) from (select * from touched_project union all select * from touched_goal) changes
    ) from posted
  `);
  const [row] = await db
    .select({ update: projectUpdate, projectName: project.name, goalTitle: projectGoal.title,
      parentVersions: offlineCreate.parentVersions })
    .from(projectUpdate)
    .leftJoin(offlineCreate, and(
      eq(offlineCreate.userId, userId), eq(offlineCreate.resource, "activity"), eq(offlineCreate.operationKey, id),
    ))
    .leftJoin(project, eq(project.id, projectUpdate.projectId))
    .leftJoin(projectGoal, eq(projectGoal.id, projectUpdate.goalId))
    .where(and(eq(projectUpdate.id, id), eq(projectUpdate.userId, userId)));
  return row ? { ...toDto(row.update, row.projectName, row.goalTitle), parentVersions: row.parentVersions ?? [] } : null;
}

export async function createProjectUpdate(
  userId: string,
  projectId: string,
  body: string,
  mutationId?: string,
): Promise<ProjectUpdateDto | null> {
  const text = requireBody(body);
  const id = workspaceCreateId(userId, `project-update:${projectId}`, mutationId);
  if (id) return postActivityOnce(userId, id, projectId, null, text, null);
  const owned = await getProject(userId, projectId);
  if (!owned) return null;

  const [row] = await db
    .insert(projectUpdate)
    .values({
      userId,
      projectId: owned.id,
      goalId: null,
      body: text,
      progressStatus: null,
    }).returning();
  if (!row) throw new Error("Failed to create update.");
  return toDto(row, owned.name, null);
}

export async function createGoalUpdate(
  userId: string,
  goalId: string,
  body: string,
  progressStatus: GoalProgressStatus | null = null,
  mutationId?: string,
): Promise<ProjectUpdateDto | null> {
  const text = requireBody(body);
  const id = workspaceCreateId(userId, `goal-update:${goalId}`, mutationId);
  if (id) return postActivityOnce(userId, id, null, goalId, text, progressStatus);
  const owned = await getGoal(userId, goalId);
  if (!owned) return null;

  // Copy the goal's project so project feeds include goal progress posts.
  const [row] = await db
    .insert(projectUpdate)
    .values({
      userId,
      projectId: owned.projectId,
      goalId: owned.id,
      body: text,
      progressStatus,
    }).returning();
  if (!row) throw new Error("Failed to create update.");

  if (progressStatus) {
    await db
      .update(projectGoal)
      .set({ progressStatus, updatedAt: new Date() })
      .where(
        and(eq(projectGoal.id, owned.id), eq(projectGoal.userId, userId)),
      );
  }

  return toDto(row, owned.projectName, owned.title);
}

export async function deleteUpdate(
  userId: string,
  updateId: string,
): Promise<boolean> {
  const deleted = await db
    .delete(projectUpdate)
    .where(
      and(eq(projectUpdate.id, updateId), eq(projectUpdate.userId, userId)),
    )
    .returning({ id: projectUpdate.id });
  return deleted.length > 0;
}

/** Touch the parent project's updatedAt when an update is posted. */
export async function bumpProjectUpdatedAt(
  userId: string,
  projectId: string | null,
): Promise<void> {
  if (!projectId) return;
  await db
    .update(project)
    .set({ updatedAt: new Date() })
    .where(and(eq(project.id, projectId), eq(project.userId, userId)));
}
