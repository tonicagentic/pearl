import type { QueryClient } from "@tanstack/react-query";
import { localArtifactText, type ArtifactsPayload } from "../artifacts-client";
import { setChatProject, setChatGoal } from "../chats-client";
import type { GoalWorkspaceDto } from "../goals-client";
import { HttpError } from "../http";
import { createTempId } from "../offline-mutation-queue";
import {
  createProjectFileRequest, createProjectLabelRequest, createProjectLinkRequest,
  deleteProjectLinkRequest, fetchProjectLabels, linkProjectArtifactRequest, linkProjectPinRequest,
  setProjectLabelsRequest, unlinkProjectArtifactRequest, unlinkProjectPinRequest,
  updateProjectFileRequest, updateProjectLinkRequest,
  type ProjectArtifactDto, type ProjectChatDto, type ProjectLabelDto,
  type ProjectLinkDto, type ProjectPinDto, type ProjectWorkspaceDto,
} from "../projects-client";
import { queryKeys as keys } from "../query-client";
import {
  createGoalUpdateRequest, createProjectUpdateRequest, deleteUpdateRequest, type GoalProgressStatus,
  type ProjectUpdateDto,
} from "../updates-client";
import { enqueueAction, registerAction } from "./actions";
import { currentStore, hasStore, putLocal, transaction } from "./store";
import { cacheGoal, cacheProject, fileKey, labelsKey, reconcile } from "./workspace-cache";

type FileData = Awaited<ReturnType<typeof updateProjectFileRequest>>;
type Change =
  | { type: "link"; row: ProjectLinkDto }
  | { type: "edit-link"; id: string; patch: { title?: string; url?: string } }
  | { type: "remove-link"; id: string }
  | { type: "file"; row: ProjectArtifactDto; markdown: string; slug: string }
  | { type: "edit-file"; id: string; title: string; content: string }
  | { type: "artifact"; row: ProjectArtifactDto }
  | { type: "remove-artifact"; id: string }
  | { type: "pin"; row: ProjectPinDto; create: boolean }
  | { type: "remove-pin"; id: string }
  | { type: "chat"; row: ProjectChatDto }
  | { type: "remove-chat"; id: string }
  | { type: "label"; row: ProjectLabelDto; mode: "add" | "remove" | "create" };
type ProjectChange = { projectId: string; change: Change };
type ChatChange = { chat: ProjectChatDto; projectId?: string; goalId: string | null };

const sendChatGoal = ({ chat, projectId, goalId }: ChatChange) => setChatGoal(chat.id, goalId, { projectId });
registerAction("workspace:chat-goal", sendChatGoal);

export async function changeChatGoal(client: QueryClient, change: ChatChange) {
  const { chat, goalId, projectId } = change;
  const apply = () => {
    client.setQueriesData<GoalWorkspaceDto>(
      { queryKey: keys.goals, predicate: (q) => q.queryKey.length === 2 },
      (ws) => ws && { ...ws, chats: reconcile(ws.chats, chat.id, ws.goal.id === goalId ? chat : null) },
    );
    if (projectId) patchProject(client, projectId, { type: "chat", row: chat });
  };
  if (!hasStore()) {
    await sendChatGoal(change);
    apply();
    return;
  }
  transaction(() => {
    enqueueAction("workspace:chat-goal", "workspace-chats", change);
    apply();
  });
}

async function sendChange({ projectId, change }: ProjectChange, mutationId?: string) {
  const c = change;
  switch (c.type) {
    case "link": return createProjectLinkRequest(projectId, { title: c.row.title, url: c.row.url, mutationId });
    case "edit-link": return updateProjectLinkRequest(projectId, c.id, c.patch);
    case "remove-link": return deleteProjectLinkRequest(projectId, c.id);
    case "file": return createProjectFileRequest(projectId, { title: c.row.title, markdown: c.markdown, slug: c.slug });
    case "edit-file": return (await updateProjectFileRequest(projectId, c.id, { title: c.title, content: c.content })).artifact;
    case "artifact": return linkProjectArtifactRequest(projectId, c.row.pathname);
    case "remove-artifact": return unlinkProjectArtifactRequest(projectId, c.id);
    case "pin": return linkProjectPinRequest(projectId, c.create ?
      { owner: c.row.owner, name: c.row.name, fullName: c.row.fullName } : { pinId: c.row.id });
    case "remove-pin": return unlinkProjectPinRequest(projectId, c.id);
    case "chat": return setChatProject(c.row.id, projectId);
    case "remove-chat": return setChatProject(c.id, null);
    case "label": {
      const store = currentStore();
      let label = c.row;
      if (c.mode === "create") {
        // A lost response between create and attach must not strand the label.
        const existing = (await fetchProjectLabels()).find((row) => row.name === c.row.name);
        if (currentStore() !== store) throw new Error("Workspace changed.");
        label = existing ?? await createProjectLabelRequest({ name: c.row.name, color: c.row.color });
      }
      if (currentStore() !== store) throw new Error("Workspace changed.");
      await setProjectLabelsRequest(projectId, c.mode === "remove" ? { removeLabelId: label.id } : { addLabelId: label.id });
      return label;
    }
  }
}

registerAction<ProjectChange>("workspace:project", async (input, mutationId, client) => {
  const store = currentStore();
  const result = await sendChange(input, mutationId).catch((error) => {
    if (input.change.type.startsWith("remove-") && error instanceof HttpError && error.status === 404) return;
    throw error;
  });
  if (!store || currentStore() !== store) return;
  const { projectId, change } = input;
  if (change.type === "artifact" || change.type === "file" || change.type === "remove-artifact") {
    void client.invalidateQueries({ queryKey: keys.library, exact: true });
  }
  if (result && "row" in change && result.id !== change.row.id) {
    if ("pathname" in result) {
      // Preserve edits made while the create was in flight.
      client.setQueryData<FileData>(fileKey(projectId, change.row.id), (old) => old && ({
        ...old, path: result.pathname, artifact: { ...old.artifact, pathname: result.pathname },
      }));
      client.setQueryData<ProjectWorkspaceDto>(keys.project(projectId), (ws) => ws && ({
        ...ws, artifacts: ws.artifacts.map((row) => row.id === change.row.id ? { ...row, pathname: result.pathname } : row),
      }));
      if (change.type === "file") {
        const path = change.row.pathname;
        client.setQueryData<ArtifactsPayload>(keys.library, (data) => {
          if (!data) return;
          const projectLinks = data.projectLinks.map((link) =>
            link.projectId === projectId && link.pathname === path ? { ...link, pathname: result.pathname } : link);
          putLocal("artifact-links", projectLinks);
          return { ...data, projectLinks };
        });
      }
    }
    return { tempId: change.row.id, serverId: result.id };
  }
});

function patchProject(client: QueryClient, id: string, change: Change) {
  const ws = client.getQueryData<ProjectWorkspaceDto>(keys.project(id));
  if (!ws && change.type === "chat") return;
  if (!ws) throw new Error("Reconnect to load this project.");
  const save = (patch: Partial<ProjectWorkspaceDto>) => client.setQueryData(keys.project(id), { ...ws, ...patch });
  switch (change.type) {
    case "link": save({ links: [...ws.links, change.row] }); break;
    case "edit-link": save({ links: ws.links.map((row) => row.id === change.id ? { ...row, ...change.patch } : row) }); break;
    case "remove-link": save({ links: reconcile(ws.links, change.id) }); break;
    case "file":
    case "artifact":
    case "remove-artifact": {
      const row = change.type === "remove-artifact" ? ws.artifacts.find((row) => row.id === change.id) : change.row;
      if (!row) break;
      const remove = change.type === "remove-artifact";
      save({ artifacts: reconcile(ws.artifacts, row.id, remove ? null : row) });
      if (remove) {
        client.removeQueries({ queryKey: fileKey(id, row.id) });
      }
      if (change.type === "file") client.setQueryData(fileKey(id, row.id), {
        artifact: row, content: change.markdown, path: row.pathname,
      });
      if (change.type === "artifact") {
        const content = localArtifactText(row.pathname);
        if (content !== undefined) client.setQueryData(fileKey(id, row.id), {
          artifact: row, content: content.replace(/^---\n[\s\S]*?\n---\n/, ""), path: row.pathname,
        });
      }
      client.setQueryData<ArtifactsPayload>(keys.library, (data) => {
        if (!data) return data;
        const other = data.projectLinks.filter((link) => link.projectId !== id || link.pathname !== row.pathname);
        const link = { projectId: id, projectName: ws.project.name, title: row.title, pathname: row.pathname };
        const projectLinks = remove ? other : [link, ...other];
        putLocal("artifact-links", projectLinks);
        return { ...data, projectLinks };
      });
      break;
    }
    case "edit-file": {
      const key = fileKey(id, change.id);
      const file = client.getQueryData<FileData>(key);
      if (typeof file?.content !== "string") throw new Error("Reconnect to load this file.");
      const artifact = { ...file.artifact, title: change.title };
      client.setQueryData(key, { ...file, artifact, content: change.content });
      save({ artifacts: reconcile(ws.artifacts, change.id, artifact) });
      client.setQueryData<ArtifactsPayload>(keys.library, (data) => {
        if (!data) return;
        const projectLinks = data.projectLinks.map((link) =>
          link.projectId === id && link.pathname === artifact.pathname ? { ...link, title: artifact.title } : link);
        putLocal("artifact-links", projectLinks);
        return { ...data, projectLinks };
      });
      break;
    }
    case "pin": save({ pins: reconcile(ws.pins, change.row.id, change.row) }); break;
    case "remove-pin": save({ pins: reconcile(ws.pins, change.id) }); break;
    case "label": {
      const labels = reconcile(ws.project.labels, change.row.id, change.mode === "remove" ? null : change.row);
      cacheProject(client, { ...ws.project, labels });
      if (change.mode === "create") client.setQueryData<ProjectLabelDto[]>(labelsKey, (rows) => [...(rows ?? []), change.row]);
      break;
    }
    case "remove-chat": save({ chats: reconcile(ws.chats, change.id) }); break;
    case "chat": {
      const { title, updatedAt, id: chatId } = change.row;
      client.setQueriesData<ProjectWorkspaceDto>(
        { queryKey: keys.projects, predicate: (q) => q.queryKey.length === 2 },
        (data) => data && ({
          ...data, chats: reconcile(data.chats, chatId, data.project.id === id ? { id: chatId, title, updatedAt } : null),
        }),
      );
      break;
    }
  }
}

export async function changeProject(client: QueryClient, projectId: string, change: Change) {
  if (!hasStore()) {
    const result = await sendChange({ projectId, change });
    await client.invalidateQueries({ queryKey: keys.project(projectId) });
    return result?.id;
  }
  transaction(() => {
    const entity = change.type === "chat" || change.type === "remove-chat" ? "workspace-chats" : `project:${projectId}`;
    enqueueAction("workspace:project", entity, { projectId, change });
    patchProject(client, projectId, change);
  });
  return "row" in change ? change.row.id : undefined;
}

export async function createFile(client: QueryClient, projectId: string, title: string, markdown: string) {
  const id = createTempId();
  const slug = `document-${id.slice(5)}`;
  const row = { id, projectId, title, pathname: `${slug}.md`, createdAt: new Date().toISOString(), sortOrder: 0 };
  const artifactId = await changeProject(client, projectId, { type: "file", row, markdown, slug });
  return { ...row, id: artifactId ?? id };
}

export async function saveFile(client: QueryClient, projectId: string, id: string, title: string, content: string) {
  if (!hasStore()) {
    const file = await updateProjectFileRequest(projectId, id, { title, content });
    client.setQueryData(fileKey(projectId, id), file);
    return file;
  }
  await changeProject(client, projectId, { type: "edit-file", id, title, content });
  return client.getQueryData<FileData>(fileKey(projectId, id))!;
}

const sendUpdate = (row: ProjectUpdateDto, mutationId?: string) => row.goalId
  ? createGoalUpdateRequest(row.goalId, row.body, row.progressStatus, mutationId)
  : createProjectUpdateRequest(row.projectId!, row.body, mutationId);

registerAction<ProjectUpdateDto>("workspace:update", async (row, mutationId) => {
  const saved = await sendUpdate(row, mutationId);
  return { tempId: row.id, serverId: saved.id, parentVersions: saved.parentVersions };
});

registerAction<ProjectUpdateDto>("workspace:delete-update", async (row) => {
  try {
    await deleteUpdateRequest(row.id);
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 404) throw error;
  }
});

export async function removeUpdate(client: QueryClient, row: ProjectUpdateDto) {
  const apply = () => {
    client.setQueryData<ProjectUpdateDto[]>(keys.updates, (rows) => rows && reconcile(rows, row.id));
    if (row.projectId) client.setQueryData<ProjectWorkspaceDto>(keys.project(row.projectId), (ws) =>
      ws && { ...ws, updates: reconcile(ws.updates, row.id) });
    if (row.goalId) client.setQueryData<GoalWorkspaceDto>(keys.goal(row.goalId), (ws) =>
      ws && { ...ws, updates: reconcile(ws.updates, row.id) });
  };
  if (!hasStore()) {
    await deleteUpdateRequest(row.id);
    apply();
    return;
  }
  transaction(() => {
    enqueueAction("workspace:delete-update", row.goalId ? `goal:${row.goalId}` : `project:${row.projectId}`, row);
    apply();
  });
}

export async function postUpdate(
  client: QueryClient, projectId: string | null, goalId: string | null,
  body: string, progressStatus: GoalProgressStatus | null = null,
) {
  const goal = goalId ? client.getQueryData<GoalWorkspaceDto>(keys.goal(goalId))?.goal : undefined;
  const project = projectId ? client.getQueryData<ProjectWorkspaceDto>(keys.project(projectId))?.project : undefined;
  const row: ProjectUpdateDto = {
    id: createTempId(), projectId, goalId, goalTitle: goal?.title ?? null,
    projectName: project?.name ?? goal?.projectName ?? null, body, progressStatus, createdAt: new Date().toISOString(),
  };
  if (!hasStore()) {
    await sendUpdate(row);
    if (goalId) void client.invalidateQueries({ queryKey: keys.goal(goalId) });
    if (projectId) void client.invalidateQueries({ queryKey: keys.project(projectId) });
    return;
  }
  transaction(() => {
    enqueueAction("workspace:update", goalId ? `goal:${goalId}` : `project:${projectId}`, row);
    client.setQueryData<ProjectUpdateDto[]>(keys.updates, (rows) => [row, ...(rows ?? [])]);
    if (projectId) client.setQueryData<ProjectWorkspaceDto>(keys.project(projectId), (ws) =>
      ws && { ...ws, updates: [row, ...ws.updates] });
    if (goalId) client.setQueryData<GoalWorkspaceDto>(keys.goal(goalId), (ws) =>
      ws && { ...ws, updates: [row, ...ws.updates] });
    if (goal && progressStatus) cacheGoal(client, { ...goal, progressStatus });
  });
}
