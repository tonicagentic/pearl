import { and, desc, eq } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { getGoal } from "@/lib/db/project-goals";
import { getProject } from "@/lib/db/projects";
import {
  project,
  projectGoal,
  projectUpdate,
  type ProjectUpdate,
} from "@/lib/db/schema";

const MAX_BODY = 4_000;
const DEFAULT_FEED_LIMIT = 40;

export type ProjectUpdateDto = {
  readonly id: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly goalId: string | null;
  readonly goalTitle: string | null;
  readonly body: string;
  readonly createdAt: string;
};

function requireBody(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) throw new Error("An update needs some text.");
  if (trimmed.length > MAX_BODY) {
    throw new Error(`Updates must be ${MAX_BODY} characters or fewer.`);
  }
  return trimmed;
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

export async function createProjectUpdate(
  userId: string,
  projectId: string,
  body: string,
): Promise<ProjectUpdateDto | null> {
  const owned = await getProject(userId, projectId);
  if (!owned) return null;

  const text = requireBody(body);
  const [row] = await db
    .insert(projectUpdate)
    .values({
      userId,
      projectId: owned.id,
      goalId: null,
      body: text,
    })
    .returning();
  if (!row) throw new Error("Failed to create update.");
  return toDto(row, owned.name, null);
}

export async function createGoalUpdate(
  userId: string,
  goalId: string,
  body: string,
): Promise<ProjectUpdateDto | null> {
  const owned = await getGoal(userId, goalId);
  if (!owned) return null;

  const text = requireBody(body);
  // Copy the goal's project so project feeds include goal progress posts.
  const [row] = await db
    .insert(projectUpdate)
    .values({
      userId,
      projectId: owned.projectId,
      goalId: owned.id,
      body: text,
    })
    .returning();
  if (!row) throw new Error("Failed to create update.");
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
