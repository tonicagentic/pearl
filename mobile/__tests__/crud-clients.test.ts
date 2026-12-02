import { addMemory, removeMemory, updateMemory } from "../src/memory-client";
import {
  createNoteRequest,
  deleteNoteRequest,
  updateNoteRequest,
} from "../src/notes-client";
import {
  createIssueRequest,
  deleteIssueRequest,
  updateIssueRequest,
} from "../src/issues-client";
import {
  createGoalRequest,
  deleteGoalRequest,
  updateGoalRequest,
} from "../src/goals-client";
import {
  createSkillRequest,
  deleteSkillRequest,
  updateSkillRequest,
} from "../src/skills-client";
import {
  createProjectRequest,
  deleteProjectRequest,
} from "../src/projects-client";
import { deleteChat } from "../src/chats-client";
import {
  createAutomationRequest,
  deleteAutomationRequest,
  updateAutomationRequest,
} from "../src/automations-client";
import { saveProfile } from "../src/profile-client";

const mockSessionInvalid = jest.fn();

jest.mock("@/src/eve-transport", () => ({
  AGENT_URL: "https://pearl.test",
  getAuthCookie: () => "session-token",
}));

jest.mock("@/src/session-store", () => ({
  sessionInvalid: () => mockSessionInvalid(),
}));

type Call = { url: string; method: string; body: unknown };

const calls: Call[] = [];

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

const record = {
  id: "rec-1",
  title: "Hello",
  name: "Hello",
  markdown: "",
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
  status: "open",
  state: "active",
  description: null,
  dueDate: null,
  reviewDate: null,
  resolvedAt: null,
  areaId: "area",
  areaName: "Inbox",
  projectId: null,
  labels: [],
};

beforeEach(() => {
  calls.length = 0;
  mockSessionInvalid.mockClear();
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    calls.push({ url, method, body });
    if (url.endsWith("/api/notes/missing")) {
      return jsonResponse({ error: "missing" }, 401) as Response;
    }
    return jsonResponse({
      note: record,
      issue: record,
      goal: record,
      skill: record,
      project: record,
      automation: record,
      profile: { displayName: "Ada" },
      deleted: true,
      ok: true,
      entries: [],
      recallCharacters: 0,
      recallLimit: 1000,
    }) as Response;
  }) as unknown as typeof fetch;
});

function lastCall(): Call {
  const call = calls.at(-1);
  if (!call) throw new Error("expected a request");
  return call;
}

describe("settings and workspace CRUD clients", () => {
  it("sends the signed-in bearer token", async () => {
    await createNoteRequest({ title: "Hello" });
    const headers = (global.fetch as jest.Mock).mock.calls[0][1].headers as Record<
      string,
      string
    >;
    expect(headers.authorization).toBe("Bearer session-token");
  });

  it("creates, updates, and deletes a note", async () => {
    await createNoteRequest({ title: "Hello", markdown: "body" });
    expect(lastCall()).toMatchObject({
      url: "https://pearl.test/api/notes",
      method: "POST",
      body: { title: "Hello", markdown: "body" },
    });

    await updateNoteRequest("note 1", { title: "Renamed" });
    expect(lastCall()).toMatchObject({
      url: "https://pearl.test/api/notes/note%201",
      method: "PATCH",
      body: { title: "Renamed" },
    });

    await deleteNoteRequest("note 1");
    expect(lastCall()).toMatchObject({
      url: "https://pearl.test/api/notes/note%201",
      method: "DELETE",
    });
  });

  it("creates, updates, and deletes a task through the issues ops", async () => {
    await createIssueRequest({ title: "Pay rent" });
    expect(lastCall()).toMatchObject({
      url: "https://pearl.test/api/issues",
      method: "POST",
      body: { op: "create", title: "Pay rent", areaName: "Inbox" },
    });

    await updateIssueRequest("task-1", { title: "Pay rent tomorrow" });
    expect(lastCall().body).toMatchObject({
      op: "update",
      id: "task-1",
      title: "Pay rent tomorrow",
    });

    await deleteIssueRequest("task-1");
    expect(lastCall().body).toMatchObject({ op: "delete", id: "task-1" });
  });

  it("creates, updates, and deletes a goal", async () => {
    await createGoalRequest({ title: "Ship" });
    expect(lastCall()).toMatchObject({
      url: "https://pearl.test/api/goals",
      method: "POST",
    });
    await updateGoalRequest("goal 1", { status: "done" });
    expect(lastCall()).toMatchObject({
      url: "https://pearl.test/api/goals/goal%201",
      method: "PATCH",
      body: { status: "done" },
    });
    await deleteGoalRequest("goal 1");
    expect(lastCall().method).toBe("DELETE");
  });

  it("creates, updates, and deletes a skill", async () => {
    const skill = {
      title: "Brief",
      slug: "brief",
      description: "Short writing",
      markdown: "Write short.",
      enabled: true,
    };
    await createSkillRequest(skill);
    expect(lastCall().body).toMatchObject({ op: "create", title: "Brief" });
    await updateSkillRequest("skill-1", { ...skill, markdown: "Shorter." });
    expect(lastCall().body).toMatchObject({ op: "update", id: "skill-1" });
    await deleteSkillRequest("skill-1");
    expect(lastCall().body).toMatchObject({ op: "delete", id: "skill-1" });
  });

  it("adds, edits, and removes a memory fact", async () => {
    await addMemory("Lives in Denver");
    expect(lastCall().body).toEqual({ op: "add", text: "Lives in Denver" });
    await updateMemory(2, "Lives in Boulder");
    expect(lastCall().body).toEqual({
      op: "update",
      index: 2,
      text: "Lives in Boulder",
    });
    await removeMemory(2);
    expect(lastCall().body).toEqual({ op: "remove", index: 2 });
    expect(lastCall().url).toBe("https://pearl.test/api/memory");
  });

  it("creates and deletes a project, chat, and automation", async () => {
    await createProjectRequest({ name: "Taxes" });
    expect(lastCall()).toMatchObject({
      url: "https://pearl.test/api/projects",
      method: "POST",
      body: { name: "Taxes" },
    });
    await deleteProjectRequest("proj 1");
    expect(lastCall()).toMatchObject({
      url: "https://pearl.test/api/projects/proj%201",
      method: "DELETE",
    });

    await deleteChat("chat 1");
    expect(lastCall()).toMatchObject({
      url: "https://pearl.test/api/chats/chat%201",
      method: "DELETE",
    });

    await createAutomationRequest({
      name: "Brief",
      instructions: "Summarize the day",
      triggerKind: "daily",
    });
    expect(lastCall().method).toBe("POST");
    await updateAutomationRequest("auto-1", { enabled: false });
    expect(lastCall()).toMatchObject({
      url: "https://pearl.test/api/automations/auto-1",
      method: "PATCH",
    });
    await deleteAutomationRequest("auto-1");
    expect(lastCall().method).toBe("DELETE");
  });

  it("saves the identity profile", async () => {
    await saveProfile({ displayName: "Ada" });
    expect(lastCall()).toMatchObject({
      url: "https://pearl.test/api/profile",
      method: "POST",
      body: { displayName: "Ada" },
    });
  });

  it("signs the session out when a write is unauthorized", async () => {
    await expect(deleteNoteRequest("missing")).rejects.toThrow();
    expect(mockSessionInvalid).toHaveBeenCalled();
  });
});
