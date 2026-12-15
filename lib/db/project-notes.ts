import { and, desc, eq } from "drizzle-orm";

import {
  decryptUserField,
  encryptUserField,
  getOrCreateUserDataKey,
  getUserDataKeyIfPresent,
} from "@/lib/crypto/user-envelope";
import { db } from "@/lib/db/client";
import { checkVersionMiss, createOnce, deleteVersioned, MutationConflict, versionGuard } from "@/lib/db/offline-mutations";
import { getGoal } from "@/lib/db/project-goals";
import { getProject } from "@/lib/db/projects";
import { project, projectNote, type ProjectNote } from "@/lib/db/schema";

const MAX_TITLE = 200;
const MAX_MARKDOWN = 200_000;

export type ProjectNoteDto = {
  readonly id: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly goalId: string | null;
  readonly title: string;
  readonly markdown: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type ProjectNoteSummaryDto = {
  readonly id: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly goalId: string | null;
  readonly title: string;
  /** First line of markdown for list secondary text (may be empty). */
  readonly preview: string | null;
  readonly updatedAt: string;
};

function notePreview(markdown: string): string | null {
  const line = markdown
    .replace(/^#+\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return line.length > 0 ? line : null;
}

function toDto(
  row: ProjectNote,
  projectName: string | null = null,
  dataKey: Buffer | null = null,
): ProjectNoteDto {
  return {
    id: row.id,
    projectId: row.projectId,
    projectName,
    goalId: row.goalId,
    title: row.title,
    markdown: decryptUserField(row.markdown, dataKey),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toSummary(
  row: ProjectNote,
  projectName: string | null = null,
  dataKey: Buffer | null = null,
): ProjectNoteSummaryDto {
  return {
    id: row.id,
    projectId: row.projectId,
    projectName,
    goalId: row.goalId,
    title: row.title,
    preview: notePreview(decryptUserField(row.markdown, dataKey)),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Default title for a new note when the caller does not supply one. */
export function defaultNoteTitle(now = new Date()): string {
  return now.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function requireTitle(title: string): string {
  const trimmed = title.trim() || defaultNoteTitle();
  if (trimmed.length > MAX_TITLE) {
    throw new Error(`Note titles must be ${MAX_TITLE} characters or fewer.`);
  }
  return trimmed;
}

async function resolveOptionalProjectId(
  userId: string,
  projectId: string | null | undefined,
): Promise<string | null> {
  if (projectId === undefined || projectId === null || projectId.trim() === "") {
    return null;
  }
  const owned = await getProject(userId, projectId.trim());
  if (!owned) throw new Error("Unknown project.");
  return owned.id;
}

async function resolveOptionalGoalId(
  userId: string,
  goalId: string | null | undefined,
): Promise<string | null> {
  if (goalId === undefined || goalId === null || goalId.trim() === "") {
    return null;
  }
  const owned = await getGoal(userId, goalId.trim());
  if (!owned) throw new Error("Unknown goal.");
  return owned.id;
}

export async function listAllNotes(
  userId: string,
): Promise<readonly ProjectNoteSummaryDto[]> {
  const [rows, dataKey] = await Promise.all([
    db
      .select({
        note: projectNote,
        projectName: project.name,
      })
      .from(projectNote)
      .leftJoin(project, eq(projectNote.projectId, project.id))
      .where(eq(projectNote.userId, userId))
      .orderBy(desc(projectNote.updatedAt)),
    getUserDataKeyIfPresent(userId),
  ]);

  return rows.map((row) => toSummary(row.note, row.projectName ?? null, dataKey));
}

export async function listProjectNotes(
  userId: string,
  projectId: string,
): Promise<readonly ProjectNoteSummaryDto[]> {
  const owned = await getProject(userId, projectId);
  if (!owned) return [];

  const [rows, dataKey] = await Promise.all([
    db
      .select()
      .from(projectNote)
      .where(
        and(
          eq(projectNote.projectId, projectId),
          eq(projectNote.userId, userId),
        ),
      )
      .orderBy(desc(projectNote.updatedAt)),
    getUserDataKeyIfPresent(userId),
  ]);

  return rows.map((row) => toSummary(row, owned.name, dataKey));
}

export async function listGoalNotes(
  userId: string,
  goalId: string,
): Promise<readonly ProjectNoteSummaryDto[]> {
  const owned = await getGoal(userId, goalId);
  if (!owned) return [];

  const [rows, dataKey] = await Promise.all([
    db
      .select({
        note: projectNote,
        projectName: project.name,
      })
      .from(projectNote)
      .leftJoin(project, eq(projectNote.projectId, project.id))
      .where(
        and(eq(projectNote.goalId, goalId), eq(projectNote.userId, userId)),
      )
      .orderBy(desc(projectNote.updatedAt)),
    getUserDataKeyIfPresent(userId),
  ]);

  return rows.map((row) => toSummary(row.note, row.projectName ?? null, dataKey));
}

export async function getNote(
  userId: string,
  noteId: string,
): Promise<ProjectNoteDto | null> {
  const [[row], dataKey] = await Promise.all([
    db
      .select({
        note: projectNote,
        projectName: project.name,
      })
      .from(projectNote)
      .leftJoin(project, eq(projectNote.projectId, project.id))
      .where(and(eq(projectNote.id, noteId), eq(projectNote.userId, userId)))
      .limit(1),
    getUserDataKeyIfPresent(userId),
  ]);
  return row ? toDto(row.note, row.projectName ?? null, dataKey) : null;
}

export async function getProjectNote(
  userId: string,
  projectId: string,
  noteId: string,
): Promise<ProjectNoteDto | null> {
  const note = await getNote(userId, noteId);
  if (!note || note.projectId !== projectId) return null;
  return note;
}

export async function createNote(
  userId: string,
  input: {
    readonly title?: string;
    readonly markdown?: string;
    readonly projectId?: string | null;
    readonly goalId?: string | null;
  },
  key?: string,
): Promise<ProjectNoteDto> {
  const projectId = await resolveOptionalProjectId(userId, input.projectId);
  const goalId = await resolveOptionalGoalId(userId, input.goalId);
  const title = requireTitle(input.title ?? "");
  const markdown = (input.markdown ?? "").slice(0, MAX_MARKDOWN);
  const dataKey = await getOrCreateUserDataKey(userId);
  const storedMarkdown = encryptUserField(markdown, dataKey);

  const insert = db
    .insert(projectNote)
    .values({
      userId,
      projectId,
      goalId,
      title,
      markdown: storedMarkdown,
    });
  if (key) return createOnce(userId, "note", key, insert.returning({ id: projectNote.id }), getNote);
  const [row] = await insert.returning();
  if (!row) throw new Error("Failed to create note.");

  let projectName: string | null = null;
  if (projectId) {
    const owned = await getProject(userId, projectId);
    projectName = owned?.name ?? null;
  }
  return toDto(row, projectName, dataKey);
}

export async function createProjectNote(
  userId: string,
  projectId: string,
  input: {
    readonly title?: string;
    readonly markdown?: string;
  },
  key?: string,
): Promise<ProjectNoteDto | null> {
  const owned = await getProject(userId, projectId);
  if (!owned) return null;
  const note = await createNote(userId, { ...input, projectId }, key);
  if (note.projectId !== projectId) throw new MutationConflict("Note belongs to a different project.");
  return note;
}

function noteScope(userId: string, noteId: string, projectId?: string) {
  return and(
    eq(projectNote.id, noteId),
    eq(projectNote.userId, userId),
    projectId === undefined ? undefined : eq(projectNote.projectId, projectId),
  );
}

export async function updateNote(
  userId: string,
  noteId: string,
  input: {
    readonly title?: string;
    readonly markdown?: string;
    readonly projectId?: string | null;
    readonly goalId?: string | null;
  },
  version?: number,
  withinProject?: string,
): Promise<ProjectNoteDto | null> {
  const existing = await getNote(userId, noteId);
  if (!existing || (withinProject !== undefined && existing.projectId !== withinProject)) return null;

  const title =
    input.title !== undefined ? requireTitle(input.title) : existing.title;
  const markdown =
    input.markdown !== undefined
      ? input.markdown.slice(0, MAX_MARKDOWN)
      : existing.markdown;
  const projectId =
    input.projectId !== undefined
      ? await resolveOptionalProjectId(userId, input.projectId)
      : existing.projectId;
  const goalId =
    input.goalId !== undefined
      ? await resolveOptionalGoalId(userId, input.goalId)
      : existing.goalId;

  const dataKey = await getOrCreateUserDataKey(userId);
  const storedMarkdown = encryptUserField(markdown, dataKey);

  const scope = noteScope(userId, noteId, withinProject);
  const [row] = await db
    .update(projectNote)
    .set({
      title,
      markdown: storedMarkdown,
      projectId,
      goalId,
      updatedAt: new Date(),
    })
    .where(and(scope, versionGuard(projectNote, version)))
    .returning();
  if (!row) {
    await checkVersionMiss(projectNote, scope, version);
    return null;
  }

  let projectName: string | null = null;
  if (row.projectId) {
    const owned = await getProject(userId, row.projectId);
    projectName = owned?.name ?? null;
  }
  return toDto(row, projectName, dataKey);
}

export async function updateProjectNote(
  userId: string,
  projectId: string,
  noteId: string,
  input: {
    readonly title?: string;
    readonly markdown?: string;
  },
  version?: number,
): Promise<ProjectNoteDto | null> {
  return updateNote(userId, noteId, input, version, projectId);
}

export async function deleteNote(
  userId: string,
  noteId: string,
  version?: number,
): Promise<boolean> {
  return deleteVersioned(projectNote, noteScope(userId, noteId), version);
}

export async function deleteProjectNote(
  userId: string,
  projectId: string,
  noteId: string,
  version?: number,
): Promise<boolean> {
  return deleteVersioned(projectNote, noteScope(userId, noteId, projectId), version);
}
