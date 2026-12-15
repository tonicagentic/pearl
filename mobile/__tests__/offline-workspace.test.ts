import { QueryClient } from "@tanstack/react-query";
import { queryKeys as keys } from "@/src/query-client";
import {
  cacheProject, cacheGoal, cacheTask, cacheNote, createNote, deleteNote,
  deleteTask, deleteWorkspace, editGoal, fileKey, linkNote, resolveTask,
} from "@/src/offline/workspace-cache";
import { changeChatGoal, changeProject, createFile, postUpdate, removeUpdate, saveFile } from "@/src/offline/workspace-actions";
import { movePage, newPage, parentChoices, restoreRevision, setPageTrash } from "@/src/offline/wiki";
import { guardedRead, mergePending } from "@/src/offline/workspace-read";
import { readGoal, readNote, readProject, readWikiPage, syncWorkspace } from "@/src/offline/workspace";
import { queuedActions, executeAction } from "@/src/offline/actions";
import { putLocal } from "@/src/offline/store";
import type { ProjectDto, ProjectWorkspaceDto } from "@/src/projects-client";
import type { GoalDto, GoalWorkspaceDto } from "@/src/goals-client";
import type { IssueDto } from "@/src/issues-client";
import type { WikiRevisionDto } from "@/src/wiki-client";
import { authedJson } from "@/src/http";
import type { OfflineMutationOp } from "@/src/offline-mutation-queue";

jest.mock("@/src/offline/store", () => {
  const records = new Map();
  return {
    hasStore: () => true, currentStore: () => records, transaction: (fn: () => unknown) => fn(),
    getLocal: (key: string) => records.get(key),
    putLocal: (key: string, value: unknown) => records.set(key, value),
    removeLocal: (key: string) => records.delete(key),
  };
});
jest.mock("expo-crypto", () => {
  let n = 0;
  return { randomUUID: () => `action-${++n}` };
});
jest.mock("@/src/offline-mutation-queue", () => {
  let n = 0;
  return { createTempId: () => `temp:${++n}`, isTempId: (id: string) => id.startsWith("temp:") };
});
jest.mock("@/src/eve-transport", () => ({ AGENT_URL: "", getAuthCookie: () => null }));
jest.mock("@/src/http", () => ({ authedJson: jest.fn() }));
jest.mock("@/src/artifacts-client", () => ({
  localArtifactText: () => undefined, isTextArtifact: (name: string) => name.endsWith(".md"),
}));
jest.mock("@/src/chats-client", () => ({}));
jest.mock("@/src/session-store", () => ({}));
jest.mock("@/src/workbench-client", () => ({ fetchWorkbenchPins: async () => ({ pins: [] }) }));

const task = { id: "t", projectId: "p", goalId: "g", title: "Review", status: "open", state: "active" } as IssueDto;
const project = { id: "p", name: "Mobile", labels: [], openIssueCount: 0, resolvedIssueCount: 0 } as unknown as ProjectDto;
const goal = { id: "g", title: "Ship", projectId: "p", projectName: "Mobile", status: "active" } as GoalDto;
const enqueue = (op: OfflineMutationOp) => putLocal("outbox", [...queuedActions(), { op }]);
let client: QueryClient;
const projectDetail = () => client.getQueryData<ProjectWorkspaceDto>(keys.project("p"))!;
const goalDetail = () => client.getQueryData<GoalWorkspaceDto>(keys.goal("g"))!;
const originalFetch = global.fetch;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  putLocal("outbox", []);
  cacheProject(client, project);
  cacheGoal(client, goal);
});
afterEach(() => {
  client.clear();
  global.fetch = originalFetch;
  jest.resetAllMocks();
});

test("edits and deletes propagate through lists, linked records, counts and detail bodies", async () => {
  cacheTask(client, task.id, task);
  resolveTask(client, enqueue, task, true);
  expect(projectDetail().project.resolvedIssueCount).toBe(1);
  expect(goalDetail().tasks[0]?.status).toBe("resolved");
  deleteTask(client, enqueue, task.id);
  expect(projectDetail().issues).toEqual([]);
  expect(goalDetail().tasks).toEqual([]);
  expect(client.getQueryData(keys.task("t"))).toBeUndefined();
  const note = await createNote(client, enqueue, { goalId: "g" });
  cacheNote(client, { ...note, markdown: "Draft", title: "Changed" });
  expect(projectDetail().notes[0]?.title).toBe("Changed");
  expect(goalDetail().notes[0]?.id).toBe(note.id);
  expect(client.getQueryData(keys.note(note.id))).toMatchObject({ markdown: "Draft" });
  deleteNote(client, enqueue, note.id);
  expect(projectDetail().notes).toEqual([]);
  expect(goalDetail().notes).toEqual([]);
});

test("attaching a summary never fabricates a document body, and deleting a parent unfiles children", () => {
  const summary = { id: "n", projectId: "p", projectName: "Mobile", goalId: "g", title: "Draft", updatedAt: "today" };
  cacheNote(client, summary);
  cacheTask(client, task.id, task);
  expect(client.getQueryData(keys.note("n"))).toBeUndefined();
  deleteWorkspace(client, enqueue, "project", "p");
  expect(goalDetail().goal.projectId).toBeNull();
  expect(goalDetail().notes[0]?.projectId).toBeNull();
  expect(client.getQueryData(keys.task("t"))).toMatchObject({ projectId: null, goalId: "g" });
  expect(mergePending("task", [task], [])).toMatchObject([{ projectId: null, goalId: "g" }]);
  deleteWorkspace(client, enqueue, "goal", "g");
  expect(client.getQueryData(keys.notes)).toMatchObject([{ goalId: null }]);
  expect(mergePending("note", [summary], [])).toMatchObject([{ projectId: null, goalId: null }]);
});

test("missing bodies are not editable, and the first body download keeps outstanding attachments", async () => {
  const summary = { id: "n", title: "Pending", projectId: null, goalId: null, projectName: null, updatedAt: "now" };
  const { signal } = new AbortController();
  linkNote(client, enqueue, summary, { goalId: "g", projectId: "p", projectName: "Mobile" });
  expect(client.getQueryData(keys.note("n"))).toBeUndefined();
  jest.mocked(authedJson).mockResolvedValueOnce({ note: summary }).mockResolvedValueOnce({ page: summary });
  await expect(readNote(client, "n", signal)).rejects.toThrow("body unavailable");
  await expect(readWikiPage(client, "w", signal)).rejects.toThrow("content unavailable");
  jest.mocked(authedJson).mockResolvedValueOnce({ note: { ...summary, markdown: "Original" } });
  const note = await readNote(client, "n", signal);
  expect(note).toMatchObject({ markdown: "Original", goalId: "g", projectId: "p" });
  cacheNote(client, note);
  linkNote(client, enqueue, note, { goalId: null });
  expect(client.getQueryData(keys.note("n"))).toMatchObject({ markdown: "Original", goalId: null, projectId: "p" });
  expect(goalDetail().notes).toEqual([]);
  expect(projectDetail().notes).toHaveLength(1);
});

test("stale refreshes cannot replace pending edits or resurrect tombstones", async () => {
  let finish!: (result: GoalDto) => void;
  const inflight = guardedRead(client, keys.goals, () => false, () =>
    new Promise<GoalDto[]>((resolve) => { finish = (result) => resolve([result]); }));
  editGoal(client, enqueue, goal, { status: "done", projectId: null });
  finish(goal);
  expect(await inflight).toMatchObject([{ status: "done" }]);
  expect(projectDetail().goals).toEqual([]);
  expect(mergePending("goal", [goal], [goalDetail().goal])[0]?.status).toBe("done");
  deleteWorkspace(client, enqueue, "goal", "g");
  expect(mergePending("goal", [goal], [])).toEqual([]);
});

test("progress posts, files and URL links remain visible through attempted refetch", async () => {
  await postUpdate(client, "p", "g", "Ready", "on_track");
  expect(goalDetail().goal.progressStatus).toBe("on_track");
  expect(goalDetail().updates[0]).toEqual(projectDetail().updates[0]);
  const file = await createFile(client, "p", "Notes", "Body");
  await saveFile(client, "p", file.id, "Edited", "Draft");
  expect(client.getQueryData(fileKey("p", file.id))).toMatchObject({ content: "Draft" });
  await changeProject(client, "p", { type: "link", row: {
    id: "temp:link", projectId: "p", url: "https://example.com", title: "URL", createdAt: "now", sortOrder: 0,
  } });
  await changeProject(client, "p", { type: "edit-link", id: "temp:link", patch: { title: "Docs" } });
  const { signal } = new AbortController();
  expect((await readProject(client, "p", signal)).links[0]?.title).toBe("Docs");
  expect((await readGoal(client, "g", signal)).updates[0]?.body).toBe("Ready");
  await changeProject(client, "p", { type: "remove-link", id: "temp:link" });
  expect(projectDetail().links).toEqual([]);
  await removeUpdate(client, goalDetail().updates[0]!);
  expect(goalDetail().updates).toEqual([]);
  expect(projectDetail().updates).toEqual([]);
  expect(client.getQueryData(keys.updates)).toEqual([]);
});

test("attaching a chat moves its project and goal membership; detaching the goal keeps the project", async () => {
  const chat = { id: "c", title: "Design", updatedAt: "today" };
  cacheGoal(client, { ...goal, id: "g2" });
  await changeChatGoal(client, { chat, goalId: "g", projectId: "p" });
  expect(goalDetail().chats).toEqual([chat]);
  await changeChatGoal(client, { chat, goalId: "g2" });
  expect(goalDetail().chats).toEqual([]);
  expect(client.getQueryData(keys.goal("g2"))).toMatchObject({ chats: [chat] });
  await changeChatGoal(client, { chat, goalId: null });
  expect(client.getQueryData(keys.goal("g2"))).toMatchObject({ chats: [] });
  expect(projectDetail().chats).toEqual([chat]);
});

test("wiki create replay uses its stable mutation ID and returns the temp-ID mapping", async () => {
  const page = await newPage(client, null);
  const item = queuedActions()[0]!;
  if (item.op.kind !== "registered") throw new Error("Missing create");
  jest.mocked(authedJson).mockResolvedValue({ page: { id: "wiki-id" } });
  await expect(executeAction(item.op, item.queueId, client)).resolves.toEqual({ tempId: page.id, serverId: "wiki-id" });
  expect(authedJson).toHaveBeenCalledWith("/api/wiki", expect.objectContaining({
    json: expect.objectContaining({ mutationId: item.queueId }),
  }));
});

test("wiki moves update the body and tree and reject cycles before enqueue", async () => {
  const parent = await newPage(client, null);
  const child = await newPage(client, parent.id);
  const other = await newPage(client, null);
  expect(parentChoices([parent, child, other], parent.id)).toEqual([other]);
  await expect(movePage(client, parent.id, child.id)).rejects.toThrow("Choose another parent");
  expect(queuedActions()).toHaveLength(3);
  await movePage(client, child.id, other.id);
  expect(client.getQueryData(keys.wikiPage(child.id))).toMatchObject({ parentId: other.id });
  expect(client.getQueryData(keys.wiki)).toContainEqual(expect.objectContaining({ id: child.id, parentId: other.id }));
});

test("revision replay uses the saved base version and does not overwrite newer text", async () => {
  const page = await newPage(client, null);
  const revision = { id: "prev", pageId: page.id, title: "Before", markdown: "Before" } as WikiRevisionDto;
  const restored = await restoreRevision(client, page.id, revision);
  const item = queuedActions()[1]!;
  if (item.op.kind !== "registered") throw new Error("Missing restore");
  client.setQueryData(keys.wikiPage(page.id), { ...restored, markdown: "New edits" });
  jest.mocked(authedJson).mockResolvedValue({ page: restored });
  await executeAction(item.op, item.queueId, client);
  expect(authedJson).toHaveBeenCalledWith(expect.stringContaining("/restore"), expect.objectContaining({
    json: { revisionId: revision.id, expectedVersion: page.version },
  }));
  expect(client.getQueryData(keys.wikiPage(page.id))).toMatchObject({ markdown: "New edits" });
});

test("wiki trash and restore preserve child bodies and promote orphaned children", async () => {
  const parent = await newPage(client, null);
  const child = await newPage(client, parent.id);
  await restoreRevision(client, child.id, { pageId: child.id, id: "rev", title: "Guide", markdown: "Offline" } as WikiRevisionDto);
  await setPageTrash(client, parent.id, false);
  expect(client.getQueryData(keys.wiki)).toEqual([]);
  expect(client.getQueryData(keys.wikiTrash)).toHaveLength(2);
  await setPageTrash(client, child.id, true);
  expect(client.getQueryData(keys.wikiPage(child.id))).toMatchObject({ markdown: "Offline", parentId: null, deletedAt: null });
  expect(client.getQueryData(keys.wikiTrash)).toHaveLength(1);
});

test("sync pulls old tasks, unopened bodies, revisions, labels and details, but skips binary files", async () => {
  const pages = [{ id: "w", version: 2, updatedAt: "today", deletedAt: null }];
  const routes: Record<string, unknown> = {
    "/api/issues?all=1": { issues: [task] },
    "/api/goals": { goals: [goal] }, "/api/goals/g": goalDetail(),
    "/api/projects": { projects: [project] }, "/api/project-labels": { labels: [] },
    "/api/projects/p": { ...projectDetail(), artifacts: [{ id: "a", pathname: "a.md" }, { id: "img", pathname: "a.png" }] },
    "/api/projects/p/files/a": { content: "File body" },
    "/api/updates?limit=40": { updates: [] },
    "/api/notes": { notes: [{ id: "n", updatedAt: "today" }] },
    "/api/notes/n": { note: { id: "n", markdown: "Note body", updatedAt: "today" } },
    "/api/wiki": { pages }, "/api/wiki?trash=1": { pages: [] },
    "/api/wiki/w": { page: { ...pages[0], markdown: "Wiki body" } },
    "/api/wiki/w/revisions": { revisions: [{ id: "old" }] },
  };
  jest.mocked(authedJson).mockImplementation(async (path) => routes[path]);
  global.fetch = jest.fn(async (url) => ({ ok: true, json: async () => routes[String(url)] })) as unknown as typeof fetch;
  await syncWorkspace(new AbortController().signal, client);
  expect(client.getQueryData(keys.task("t"))).toMatchObject(task);
  expect(client.getQueryData(keys.note("n"))).toMatchObject({ markdown: "Note body" });
  expect(client.getQueryData(keys.wikiPage("w"))).toMatchObject({ markdown: "Wiki body" });
  expect(client.getQueryData(keys.wikiRevisions("w"))).toHaveLength(1);
  expect(client.getQueryData(fileKey("p", "a"))).toMatchObject({ content: "File body" });
  expect(client.getQueryData(fileKey("p", "img"))).toBeUndefined();
});

test("an aborted sync does not fetch or publish anything", async () => {
  const controller = new AbortController();
  controller.abort();
  await syncWorkspace(controller.signal, client);
  expect(authedJson).not.toHaveBeenCalled();
  expect(projectDetail().project.id).toBe("p");
});
