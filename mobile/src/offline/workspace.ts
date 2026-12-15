import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { fetchAllGoals, fetchGoalWorkspace, type GoalWorkspaceDto } from "../goals-client";
import { fetchIssues, type IssueDto } from "../issues-client";
import { isTextArtifact } from "../artifacts-client";
import { fetchAllNotes, fetchNote, type NoteDto, type NoteSummaryDto } from "../notes-client";
import { isTempId } from "../offline-mutation-queue";
import {
  fetchProjects, fetchProjectWorkspace, fetchProjectLabels,
  fetchProjectFileContent, type ProjectWorkspaceDto,
} from "../projects-client";
import { queryKeys as keys } from "../query-client";
import { fetchRecentUpdates } from "../updates-client";
import { fetchWikiPage, listWikiPages, listWikiRevisions, type WikiPageDto, type WikiRevisionDto } from "../wiki-client";
import { fetchWorkbenchPins } from "../workbench-client";
import { hasPendingAction, hasPendingCore, queuedActions } from "./actions";
import { fileKey, labelsKey, pinsKey } from "./workspace-cache";
import { guardedRead, mergePending } from "./workspace-read";
import { currentStore } from "./store";
import "./workspace-actions";
import "./wiki";
import "./responsibilities";

function updatesPending(projectId?: string) {
  return queuedActions().some(({ op }) =>
    op.kind === "goal:delete" || op.kind === "project:delete" ||
    (op.kind === "registered" && (op.action === "workspace:update" || op.action === "workspace:delete-update")
      && (!projectId || (op.payload as { projectId: string | null }).projectId === projectId)));
}

export function readProject(client: QueryClient, id: string, signal: AbortSignal) {
  const key = keys.project(id);
  return guardedRead(client, key, () => hasPendingAction(`project:${id}`) || hasPendingCore("project", id), async () => {
    const row = await fetchProjectWorkspace(id, signal);
    const old = client.getQueryData<ProjectWorkspaceDto>(key);
    return {
      ...row,
      project: old && hasPendingCore("task") ? {
        ...row.project,
        openIssueCount: old.project.openIssueCount,
        resolvedIssueCount: old.project.resolvedIssueCount,
      } : row.project,
      issues: mergePending("task", row.issues, old?.issues),
      notes: mergePending("note", row.notes, old?.notes),
      goals: mergePending("goal", row.goals, old?.goals),
      updates: old && updatesPending(id) ? old.updates : row.updates,
      chats: old && hasPendingAction("workspace-chats") ? old.chats : row.chats,
    };
  });
}

export function readGoal(client: QueryClient, id: string, signal: AbortSignal) {
  const key = keys.goal(id);
  return guardedRead(client, key, () => hasPendingAction(`goal:${id}`) || hasPendingCore("goal", id), async () => {
    const row = await fetchGoalWorkspace(id, signal);
    const old = client.getQueryData<GoalWorkspaceDto>(key);
    return {
      ...row,
      goal: mergePending("goal", [row.goal], old && [old.goal])[0] ?? row.goal,
      tasks: mergePending("task", row.tasks, old?.tasks),
      notes: mergePending("note", row.notes, old?.notes),
      chats: old && hasPendingAction("workspace-chats") ? old.chats : row.chats,
      updates: old && updatesPending(row.goal.projectId ?? undefined) ? old.updates : row.updates,
    };
  });
}

export function readNote(client: QueryClient, id: string, signal: AbortSignal) {
  return guardedRead(client, keys.note(id), () => hasPendingCore("note", id), async () => {
    const note = await fetchNote(id, signal);
    // A summary-only attachment may have queued before this first body read.
    const summary = client.getQueryData<NoteSummaryDto[]>(keys.notes)?.find((row) => row.id === id);
    if (summary && hasPendingCore("note", id)) {
      return { ...note, projectId: summary.projectId, projectName: summary.projectName, goalId: summary.goalId };
    }
    return mergePending("note", [note], undefined)[0] ?? note;
  });
}

export function readWikiPage(client: QueryClient, id: string, signal: AbortSignal, trash = false) {
  return guardedRead(client, keys.wikiPage(id),
    () => hasPendingCore("wiki", id) || hasPendingAction(`wiki:${id}`) || hasPendingAction("wiki-tree"),
    () => fetchWikiPage(id, signal, trash));
}

export function readFile(client: QueryClient, projectId: string, id: string, signal: AbortSignal) {
  return guardedRead(client, fileKey(projectId, id),
    () => hasPendingAction(`project:${projectId}`),
    () => fetchProjectFileContent(projectId, id, signal));
}

/** Background reads must not win a race with a local write, a newer read,
 * or a lock/account switch. A failed body leaves its last good copy intact. */
export async function syncWorkspace(signal: AbortSignal, client: QueryClient): Promise<void> {
  const source = { client, signal };
  const store = currentStore();
  const stopped = () => signal.aborted || store !== currentStore();
  const jobs: (() => Promise<void>)[] = [];
  const errors: unknown[] = [];
  async function load<T>(key: QueryKey, fetch: () => Promise<T>, pending = () => false) {
    if (stopped() || pending()) return client.getQueryData<T>(key);
    const before = client.getQueryState(key)?.dataUpdateCount;
    const data = await fetch();
    if (stopped() || pending() || client.getQueryState(key)?.dataUpdateCount !== before) {
      return client.getQueryData<T>(key);
    }
    client.setQueryData(key, data);
    return data;
  }
  function prune(key: QueryKey, rows: readonly { id: string }[]) {
    if (stopped()) return;
    const ids = new Set(rows.map((row) => row.id));
    client.removeQueries({ queryKey: key, predicate: (query) => {
      const id = query.queryKey[key.length];
      return typeof id === "string" && !ids.has(id) && !query.isActive();
    } });
  }
  jobs.push(async () => {
    const result = await load(keys.tasks, () => fetchIssues(source));
    if (!result || stopped()) return;
    prune(keys.tasks, result.issues);
    const pending = new Set(queuedActions().flatMap(({ op }) =>
      op.kind.startsWith("task:") ? "id" in op ? [op.id] : "tempId" in op ? [op.tempId] : [] : []));
    for (const task of result.issues) {
      const saved = client.getQueryData<IssueDto>(keys.task(task.id));
      if (pending.has(task.id) || task === saved ||
        (task.updatedAt && saved?.updatedAt === task.updatedAt && saved.state === task.state &&
          saved.projectId === task.projectId && saved.goalId === task.goalId)) continue;
      client.setQueryData(keys.task(task.id), task);
    }
  }, async () => {
    const rows = await load(keys.notes, () => fetchAllNotes(source));
    if (!rows || signal.aborted) return;
    prune(keys.notes, rows);
    for (const row of rows) {
      const key = keys.note(row.id);
      const saved = client.getQueryData<NoteDto>(key);
      if (isTempId(row.id) || (typeof saved?.markdown === "string" && saved.updatedAt === row.updatedAt)) continue;
      jobs.push(async () => {
        await load(key, () => readNote(client, row.id, signal), () =>
          hasPendingCore("note", row.id) && (!!client.getQueryData(key) ||
            !client.getQueryData<NoteSummaryDto[]>(keys.notes)?.some((item) => item.id === row.id)));
      });
    }
  }, async () => {
    const rows = await load(keys.projects, () => fetchProjects(source));
    if (!rows || signal.aborted) return;
    prune(keys.projects, rows);
    for (const { id } of rows) if (!isTempId(id)) jobs.push(async () => {
      const ws = await load(keys.project(id), () => readProject(client, id, signal),
        () => hasPendingCore("project", id));
      if (!ws || signal.aborted) return;
      prune([...keys.project(id), "file"], ws.artifacts);
      for (const artifact of ws.artifacts) if (!isTempId(artifact.id) && isTextArtifact(artifact.pathname)) jobs.push(async () => {
        await load(fileKey(id, artifact.id), () => readFile(client, id, artifact.id, signal),
          () => !client.getQueryData<ProjectWorkspaceDto>(keys.project(id))?.artifacts.some((item) => item.id === artifact.id));
      });
    });
  }, async () => {
    const rows = await load(keys.goals, () => fetchAllGoals(source));
    if (!rows || signal.aborted) return;
    prune(keys.goals, rows);
    for (const { id } of rows) if (!isTempId(id)) jobs.push(async () => {
      await load(keys.goal(id), () => readGoal(client, id, signal), () => hasPendingCore("goal", id));
    });
  }, async () => {
    const live = await load(keys.wiki, () => listWikiPages(source));
    const trash = await load(keys.wikiTrash, () => listWikiPages({ ...source, trash: true }));
    if (!live || !trash || signal.aborted) return;
    const all = [...live, ...trash];
    prune(["wiki", "page"], all);
    prune(["wiki", "revisions"], all);
    for (const row of all) {
      if (isTempId(row.id)) continue;
      const key = keys.wikiPage(row.id);
      const saved = client.getQueryData<WikiPageDto>(key);
      const changed = typeof saved?.markdown !== "string" || saved.updatedAt !== row.updatedAt || saved.version !== row.version;
      if (changed) jobs.push(async () => {
        await load(key, () => readWikiPage(client, row.id, signal, !!row.deletedAt));
      });
      // The editor may already have the latest page while its inactive history
      // query still has the old text (including same-version coalesced saves).
      const history = keys.wikiRevisions(row.id);
      const latest = client.getQueryData<WikiRevisionDto[]>(history)?.[0];
      if (changed || !latest || latest.version !== row.version ||
          latest.markdown !== saved?.markdown || latest.title !== saved?.title) jobs.push(async () => {
        await load(history, () => listWikiRevisions(row.id, signal),
          () => hasPendingCore("wiki", row.id) || hasPendingAction(`wiki:${row.id}`));
      });
    }
  }, async () => { await load(labelsKey, () => fetchProjectLabels(source), () => queuedActions().some(({ op }) =>
    op.kind === "registered" && op.action === "workspace:project" &&
      (op.payload as { change: { type: string } }).change.type === "label")); },
  async () => { await load(pinsKey, () => fetchWorkbenchPins(source)); },
  async () => { await load(keys.updates, () => fetchRecentUpdates(40, signal), updatesPending); });

  // Limit simultaneous body requests and let successful resources finish even
  // when another endpoint is unavailable.
  async function worker() {
    while (!stopped()) {
      const job = jobs.shift();
      if (!job) return;
      try { await job(); } catch (error) { errors.push(error); }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  if (!stopped() && errors.length) throw errors[0];
}
