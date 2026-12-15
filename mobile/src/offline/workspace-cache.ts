import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import type { GoalDto, GoalWorkspaceDto } from "../goals-client";
import type { IssueDto, IssuesPayload } from "../issues-client";
import { createNoteRequest, type NoteDto, type NoteSummaryDto } from "../notes-client";
import { defaultNoteTitle, notePreviewFromMarkdown } from "../note-title";
import { createTempId, type OfflineMutationOp } from "../offline-mutation-queue";
import type { ProjectDto, ProjectWorkspaceDto } from "../projects-client";
import { queryKeys as keys } from "../query-client";
import type { ProjectUpdateDto } from "../updates-client";
import { getLocal, hasStore, subscribeLocal, transaction as persist } from "./store";

export function useWorkspaceId(id: string) {
  const resolve = () => id.startsWith("temp:") ? getLocal<string>(`alias:${id}`) ?? id : id;
  return useSyncExternalStore(subscribeLocal, resolve, resolve);
}

// The web client uses the existing in-memory mutation queue.
export function writeLocal<T>(fn: () => T) {
  return hasStore() ? persist(fn) : fn();
}

export type Enqueue = (op: OfflineMutationOp) => void;
export const fileKey = (projectId: string, id: string) =>
  ["projects", projectId, "file", id] as const;
export const labelsKey = ["project-labels"] as const;
export const pinsKey = ["workbench-pins"] as const;

type Row = { readonly id: string };

/** Keep positions on edit; insert a new relationship only on the owning side. */
export function reconcile<T extends Row>(
  rows: readonly T[], id: string, row?: T | null,
): T[] {
  if (!row) return rows.filter((item) => item.id !== id);
  if (!rows.some((item) => item.id === id)) return [row, ...rows];
  return rows.map((item) => item.id === id ? row : item);
}

// Returning undefined tells React Query not to publish or persist unrelated
// workspaces on every keystroke/autosave.
function updateDetails<T>(client: QueryClient, key: QueryKey, fn: (value: T) => T | undefined) {
  client.setQueriesData<T>(
    { queryKey: key, predicate: (query) => query.queryKey.length === 2 },
    (current) => current && fn(current),
  );
}

export function seedProject(client: QueryClient, project: ProjectDto): ProjectWorkspaceDto {
  return {
    project, agents: [], artifacts: [], chats: [], links: [], pins: [], plans: [],
    issues: client.getQueryData<IssuesPayload>(keys.tasks)?.issues.filter((row) => row.projectId === project.id) ?? [],
    goals: client.getQueryData<GoalDto[]>(keys.goals)?.filter((row) => row.projectId === project.id) ?? [],
    notes: client.getQueryData<NoteSummaryDto[]>(keys.notes)?.filter((row) => row.projectId === project.id) ?? [],
    updates: client.getQueryData<ProjectUpdateDto[]>(keys.updates)?.filter((row) => row.projectId === project.id) ?? [],
  };
}

export function seedGoal(client: QueryClient, goal: GoalDto): GoalWorkspaceDto {
  return {
    goal, chats: [],
    tasks: client.getQueryData<IssuesPayload>(keys.tasks)?.issues.filter((row) => row.goalId === goal.id) ?? [],
    notes: client.getQueryData<NoteSummaryDto[]>(keys.notes)?.filter((row) => row.goalId === goal.id) ?? [],
    updates: client.getQueryData<ProjectUpdateDto[]>(keys.updates)?.filter((row) => row.goalId === goal.id) ?? [],
  };
}

export function cacheTask(client: QueryClient, id: string, row?: IssueDto) {
  const previous = client.getQueryData<IssueDto>(keys.task(id)) ??
    client.getQueryData<IssuesPayload>(keys.tasks)?.issues.find((item) => item.id === id);
  // Project rows may omit goal membership and server timestamps.
  const task = row && { ...previous, ...row };
  if (task) client.setQueryData(keys.task(id), task);
  else client.removeQueries({ queryKey: keys.task(id) });
  client.setQueryData<IssuesPayload>(keys.tasks, (data) => ({
    viewer: { id: "", name: "", email: "" }, options: [], ...data,
    issues: reconcile(data?.issues ?? [], id, task),
  }));
  const adjust = (project: ProjectDto) => {
    if (project.id !== previous?.projectId && project.id !== task?.projectId) return project;
    const delta = (status: IssueDto["status"]) =>
      Number(task?.projectId === project.id && task.status === status) -
      Number(previous?.projectId === project.id && previous.status === status);
    return {
      ...project,
      openIssueCount: Math.max(0, project.openIssueCount + delta("open")),
      resolvedIssueCount: Math.max(0, project.resolvedIssueCount + delta("resolved")),
    };
  };
  client.setQueryData<ProjectDto[]>(keys.projects, (rows) => rows?.map(adjust));
  updateDetails<ProjectWorkspaceDto>(client, keys.projects, (ws) =>
    ws.project.id !== task?.projectId && !ws.issues.some((row) => row.id === id) ? undefined : ({
    ...ws, project: adjust(ws.project),
    issues: reconcile(ws.issues, id, task?.projectId === ws.project.id ? task : null),
  }));
  updateDetails<GoalWorkspaceDto>(client, keys.goals, (ws) =>
    ws.goal.id !== task?.goalId && !ws.tasks.some((row) => row.id === id) ? undefined : ({
    ...ws, tasks: reconcile(ws.tasks, id, task?.goalId === ws.goal.id ? task : null),
  }));
}

export function resolveTask(
  client: QueryClient,
  enqueue: Enqueue,
  task: IssueDto,
  resolved: boolean,
  completionNote?: string,
) {
  writeLocal(() => {
    enqueue({
      kind: "task:resolve",
      id: task.id,
      resolved,
      ...(completionNote !== undefined ? { completionNote } : {}),
    });
    cacheTask(client, task.id, {
      ...task, status: resolved ? "resolved" : "open",
      state: resolved ? "resolved" : task.reviewDate && task.reviewDate > new Date().toISOString().slice(0, 10) ? "dormant" : "active",
      resolvedAt: resolved ? new Date().toISOString() : null,
    });
  });
}

export function deleteTask(client: QueryClient, enqueue: Enqueue, id: string) {
  writeLocal(() => {
    enqueue({ kind: "task:delete", id });
    cacheTask(client, id);
  });
}

export function cacheGoal(client: QueryClient, goal: GoalDto) {
  client.setQueryData<GoalDto[]>(keys.goals, (rows) => reconcile(rows ?? [], goal.id, goal));
  client.setQueryData<GoalWorkspaceDto>(keys.goal(goal.id), (ws) => ({
    ...(ws ?? seedGoal(client, goal)), goal,
  }));
  updateDetails<ProjectWorkspaceDto>(client, keys.projects, (ws) =>
    ws.project.id !== goal.projectId && !ws.goals.some((row) => row.id === goal.id) ? undefined : ({
    ...ws, goals: reconcile(ws.goals, goal.id, goal.projectId === ws.project.id ? goal : null),
  }));
}

export function editGoal(
  client: QueryClient, enqueue: Enqueue, goal: GoalDto,
  payload: Extract<OfflineMutationOp, { kind: "goal:update" }>["payload"],
) {
  writeLocal(() => {
    enqueue({ kind: "goal:update", id: goal.id, payload });
    const projectName = payload.projectId === undefined ? goal.projectName :
      client.getQueryData<ProjectDto[]>(keys.projects)?.find((p) => p.id === payload.projectId)?.name ?? null;
    cacheGoal(client, { ...goal, ...payload, projectName, updatedAt: new Date().toISOString() });
  });
}

export function cacheNote(client: QueryClient, note: NoteSummaryDto | NoteDto) {
  const { id, projectId, projectName, goalId, title, updatedAt } = note;
  const summary: NoteSummaryDto = {
    id, projectId, projectName, goalId, title, updatedAt,
    preview: "markdown" in note ? notePreviewFromMarkdown(note.markdown) : note.preview,
  };
  // Linking a summary must not manufacture an editable, empty document.
  if ("markdown" in note) client.setQueryData(keys.note(id), note);
  else client.setQueryData<NoteDto>(keys.note(id), (old) => old && { ...old, ...summary });
  client.setQueryData<NoteSummaryDto[]>(keys.notes, (rows) => [summary, ...reconcile(rows ?? [], id)]);
  updateDetails<ProjectWorkspaceDto>(client, keys.projects, (ws) =>
    ws.project.id !== projectId && !ws.notes.some((row) => row.id === id) ? undefined : ({
    ...ws, notes: reconcile(ws.notes, id, projectId === ws.project.id ? summary : null),
  }));
  updateDetails<GoalWorkspaceDto>(client, keys.goals, (ws) =>
    ws.goal.id !== goalId && !ws.notes.some((row) => row.id === id) ? undefined : ({
    ...ws, notes: reconcile(ws.notes, id, goalId === ws.goal.id ? summary : null),
  }));
}

export function linkNote(
  client: QueryClient, enqueue: Enqueue, note: NoteSummaryDto,
  patch: { projectId?: string | null; goalId?: string | null; projectName?: string | null },
) {
  const { projectName, ...payload } = patch;
  const current = client.getQueryData<NoteSummaryDto[]>(keys.notes)?.find((row) => row.id === note.id) ?? note;
  writeLocal(() => {
    enqueue({ kind: "note:update", id: note.id, payload });
    cacheNote(client, {
      ...current, ...payload, projectName: projectName === undefined ? current.projectName : projectName,
    });
  });
}

export async function createNote(
  client: QueryClient, enqueue: Enqueue,
  input: { projectId?: string | null; goalId?: string | null },
) {
  const id = createTempId();
  const now = new Date().toISOString();
  const goalId = input.goalId ?? null;
  const projectId = input.projectId ?? client.getQueryData<GoalDto[]>(keys.goals)?.find((g) => g.id === goalId)?.projectId ?? null;
  const projectName = client.getQueryData<ProjectDto[]>(keys.projects)?.find((p) => p.id === projectId)?.name ?? null;
  const payload = { title: defaultNoteTitle(), markdown: "", projectId, goalId };
  if (!hasStore()) {
    const created = await createNoteRequest(payload);
    cacheNote(client, created);
    return created;
  }
  const note = { ...payload, id, projectName, createdAt: now, updatedAt: now };
  writeLocal(() => {
    enqueue({ kind: "note:create", tempId: id, payload });
    cacheNote(client, note);
  });
  return note;
}

export function deleteNote(client: QueryClient, enqueue: Enqueue, id: string) {
  writeLocal(() => {
    enqueue({ kind: "note:delete", id });
    client.removeQueries({ queryKey: keys.note(id) });
    client.setQueryData<NoteSummaryDto[]>(keys.notes, (rows) => rows && reconcile(rows, id));
    updateDetails<ProjectWorkspaceDto>(client, keys.projects, (ws) => ({ ...ws, notes: reconcile(ws.notes, id) }));
    updateDetails<GoalWorkspaceDto>(client, keys.goals, (ws) => ({ ...ws, notes: reconcile(ws.notes, id) }));
  });
}

export function cacheProject(client: QueryClient, project: ProjectDto) {
  client.setQueryData<ProjectDto[]>(keys.projects, (rows) => reconcile(rows ?? [], project.id, project));
  client.setQueryData<ProjectWorkspaceDto>(keys.project(project.id), (ws) => ({
    ...(ws ?? seedProject(client, project)), project,
  }));
}

// Match the server's SET NULL for tasks, notes and goals, and CASCADE for posts.
export function deleteWorkspace(client: QueryClient, enqueue: Enqueue, family: "project" | "goal", id: string) {
  writeLocal(() => {
    const project = family === "project";
    enqueue({ kind: project ? "project:delete" : "goal:delete", id });
    const field = project ? "projectId" : "goalId";
    const unfile = <T extends { projectId: string | null; goalId?: string | null }>(row: T): T =>
      row[field] === id ? { ...row, ...(project ? { projectId: null, projectName: null } : { goalId: null }) } : row;
    const keep = (row: ProjectUpdateDto) => row[field] !== id;
    if (project) {
      client.setQueryData<ProjectDto[]>(keys.projects, (rows) => rows && reconcile(rows, id));
      client.removeQueries({ queryKey: keys.project(id) });
    } else {
      client.removeQueries({ queryKey: keys.goal(id) });
    }
    client.setQueryData<GoalDto[]>(keys.goals, (rows) => project ? rows?.map(unfile) : rows && reconcile(rows, id));
    client.setQueryData<NoteSummaryDto[]>(keys.notes, (rows) => rows?.map(unfile));
    client.setQueryData<IssuesPayload>(keys.tasks, (data) => data && { ...data, issues: data.issues.map(unfile) });
    client.setQueryData<ProjectUpdateDto[]>(keys.updates, (rows) => rows?.filter(keep));
    updateDetails<NoteDto>(client, keys.notes, unfile);
    updateDetails<IssueDto>(client, keys.tasks, unfile);
    updateDetails<GoalWorkspaceDto>(client, keys.goals, (ws) => ({
      ...ws, goal: unfile(ws.goal), notes: ws.notes.map(unfile), tasks: ws.tasks.map(unfile), updates: ws.updates.filter(keep),
    }));
    updateDetails<ProjectWorkspaceDto>(client, keys.projects, (ws) => ({
      ...ws, goals: project ? ws.goals : reconcile(ws.goals, id),
      notes: ws.notes.map(unfile), issues: ws.issues.map(unfile), updates: ws.updates.filter(keep),
    }));
  });
}
