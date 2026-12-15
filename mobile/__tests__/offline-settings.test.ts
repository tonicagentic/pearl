import { onlineManager, QueryClient } from "@tanstack/react-query";
import { recallCharacterCount } from "@/lib/memory/file-document";
import { executeAction, queuedActions, replaceReference } from "@/src/offline/actions";
import { attachEncryptedQueries, remapQueries } from "@/src/offline/query-cache";
import { changeAgentConfig, configKey, syncAgentConfig } from "@/src/offline/agent-config";
import { agents, coder, memories, schedules, skills, syncSettings } from "@/src/offline/settings";
import { queryKeys } from "@/src/query-client";
import { putLocal } from "@/src/offline/store";
import { createAutomationRequest, deleteAutomationRequest, fetchAutomations, updateAutomationRequest } from "@/src/automations-client";
import {
  addMemory, clearMemories, fetchMemories, pinMemory, removeMemory, setHistoryEnabled, updateMemory,
} from "@/src/memory-client";
import { fetchFeed } from "@/src/feed-client";
import { fetchProfile } from "@/src/profile-client";
import { listChats } from "@/src/chats-client";
import { fetchCustomAgentConfig, upsertCustomAgentRoutineRequest } from "@/src/agent-templates-client";
import { createCustomAgentRequest } from "@/src/custom-agents-client";
import { createSkillRequest, setSkillEnabledRequest } from "@/src/skills-client";
import { updateCoderSettings } from "@/src/coder-settings-client";

const mockRecords = new Map<string, unknown>();
let mockScope = {};
let mockCount = 0;
jest.mock("@/src/offline/store", () => ({
  currentStore: () => mockScope,
  hasStore: () => true,
  getLocal: (key: string) => mockRecords.get(key),
  putLocal: (key: string, value: unknown) => mockRecords.set(key, JSON.parse(JSON.stringify(value))),
  removeLocal: (key: string) => mockRecords.delete(key),
  listLocal: (prefix: string) => [...mockRecords].filter(([key]) => key.startsWith(prefix))
    .map(([key, value]) => ({ key, value })),
  transaction: (fn: () => unknown) => fn(),
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => `id-${++mockCount}` }));
jest.mock("@/src/eve-transport", () => ({}));
jest.mock("@/src/session-store", () => ({}));
jest.mock("@/src/automations-client");
jest.mock("@/src/agent-templates-client");
jest.mock("@/src/memory-client");
jest.mock("@/src/skills-client");
jest.mock("@/src/custom-agents-client");
jest.mock("@/src/coder-settings-client");
jest.mock("@/src/feed-client");
jest.mock("@/src/profile-client");
jest.mock("@/src/capabilities-client");
jest.mock("@/src/sandbox-settings-client");
jest.mock("@/src/chats-client");

function hydrated() {
  const client = new QueryClient();
  attachEncryptedQueries(client);
  return client;
}

async function replay(client: QueryClient) {
  const [item, ...rest] = queuedActions();
  if (item.op.kind !== "registered") throw new Error("Expected a registered action");
  const remap = await executeAction(item.op, item.queueId, client);
  if (remap) remapQueries(client, remap.tempId, remap.serverId);
  putLocal("outbox", remap ? replaceReference(rest, remap.tempId, remap.serverId) : rest);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRecords.clear();
  mockScope = {};
  onlineManager.setOnline(false);
});
afterEach(() => onlineManager.setOnline(true));

const schedule = { name: "Brief", instructions: "Summarize", triggerKind: "daily" as const };

test("a paused offline draft stays paused on first sync, including after restart", async () => {
  const client = hydrated();
  const id = "temp:brief";
  await schedules.write(client, { op: "save", id, body: schedule });
  const rows = await schedules.write(client, { op: "toggle", id, enabled: false });
  expect(schedules.pending()).toBe(true);
  expect(createAutomationRequest).not.toHaveBeenCalled();
  const restored = hydrated();
  onlineManager.setOnline(true);
  expect(await schedules.read({ client: restored })).toEqual(rows);
  const server = { ...rows[0], id: "server" };
  jest.mocked(createAutomationRequest).mockResolvedValueOnce(server);
  jest.mocked(updateAutomationRequest).mockResolvedValueOnce(server);
  await replay(restored);
  expect(createAutomationRequest).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  expect(schedules.pending()).toBe(true);
  await replay(restored);
  expect(updateAutomationRequest).toHaveBeenCalledWith("server", { enabled: false });
  expect(restored.getQueryData(queryKeys.automations)).toEqual([server]);
  expect(schedules.pending()).toBe(false);
});

test("deleting a new schedule before sync does not activate it", async () => {
  const client = hydrated();
  await schedules.write(client, { op: "save", id: "temp:test", body: schedule });
  await schedules.write(client, { op: "delete", id: "temp:test" });
  await replay(client);
  await replay(client);
  expect(createAutomationRequest).not.toHaveBeenCalled();
  expect(client.getQueryData(queryKeys.automations)).toEqual([]);
});

test("a lost schedule response still allows a later deletion to reach the server", async () => {
  const client = hydrated();
  onlineManager.setOnline(true);
  const id = "temp:lost";
  const [draft] = await schedules.write(client, { op: "save", id, body: schedule });
  await schedules.write(client, { op: "delete", id });
  const [create, remove] = queuedActions();
  putLocal("outbox", [{ ...create, attempts: 2 }, remove]);
  jest.mocked(createAutomationRequest).mockResolvedValueOnce({ ...draft, id: "remote" });
  await replay(client);
  expect(createAutomationRequest).toHaveBeenCalledWith(expect.objectContaining({ mutationId: id, enabled: false }));
  expect(schedules.cached(client)).toEqual([]);
  await replay(client);
  expect(deleteAutomationRequest).toHaveBeenCalledWith("remote");
});

test("memory edits resolve server indexes by normalized text, never by array offset", async () => {
  const client = hydrated();
  const { entries } = await memories.write(client, { op: { type: "add", text: "Tea   first" } });
  expect(entries[0]).toEqual({ index: -1, text: "Tea first" });
  await memories.write(client, { op: { type: "update", index: -1, text: "Tea last" }, previousText: "Tea first" });
  const server = { entries: [{ index: 42, text: "Tea first" }], recallCharacters: 1, recallLimit: 4000 };
  jest.mocked(addMemory).mockResolvedValueOnce(server);
  jest.mocked(fetchMemories).mockResolvedValueOnce({ ...server, entries: [{ ...server.entries[0], revision: 2 }] });
  jest.mocked(updateMemory).mockResolvedValueOnce({ ...server, entries: [{ index: 42, text: "Tea last" }] });
  await replay(client);
  expect(memories.cached(client)?.entries[0].text).toBe("Tea last");
  await replay(client);
  expect(updateMemory).toHaveBeenCalledWith(42, "Tea last", 2);
});

const saved = { index: 83, text: "Tea first", pinned: false, revision: 5, source: "manual" };
const memory = { entries: [saved], historyEnabled: true, recallLimit: 4000, recallCharacters: 0 };

test("large offline stores accept additions and corrections; only pins use recall space", async () => {
  const client = hydrated();
  const entries = Array.from({ length: 150 }, (_, i) => ({
    index: i + 102, text: `${i}: ${"x".repeat(1000)}`,
  }));
  client.setQueryData(queryKeys.memories, { ...memory, entries: [saved, ...entries], historyEnabled: false });
  const added = await memories.write(client, { op: { type: "add", text: "Coffee" } });
  expect(added.entries).toHaveLength(152);
  expect(added.recallCharacters).toBe(0);
  const pinned = await memories.write(client, { op: { type: "pin", index: saved.index, pinned: true } });
  expect(pinned.recallCharacters).toBe(recallCharacterCount([saved]));
  const updated = await memories.write(client, { op: { type: "update", index: saved.index, text: "Tea only" } });
  expect(updated).toMatchObject({
    historyEnabled: false, recallCharacters: recallCharacterCount([{ ...saved, text: "Tea only" }]),
  });
  expect(updated.entries.find((entry) => entry.index === saved.index)).toEqual({
    ...saved, text: "Tea only", pinned: true,
  });
  await expect(memories.write(client, { op: { type: "add", text: "x".repeat(2049) } })).rejects.toThrow("byte");
  expect(queuedActions()).toHaveLength(3);
});

test("identity and secrets stay out of the offline facts queue", async () => {
  const client = hydrated();
  for (const text of ["My name is Example", "The password is a placeholder"]) {
    await expect(memories.write(client, { op: { type: "add", text } })).rejects.toThrow("Personal profile");
  }
  expect(queuedActions()).toHaveLength(0);
  expect(memories.cached(client)).toBeUndefined();
});

test("offline add, pin, edit and delete follow acknowledged revisions across restarts", async () => {
  const client = hydrated();
  await memories.write(client, { op: { type: "add", text: saved.text } });
  await memories.write(client, { op: { type: "pin", index: -1, pinned: true } });
  await memories.write(client, { op: { type: "update", index: -1, text: "Tea only" } });
  await memories.write(client, { op: { type: "remove", index: -1 } });
  const second = await memories.write(client, { op: { type: "add", text: "Coffee" } });
  expect(second.entries[0].index).toBe(-2);
  jest.mocked(addMemory).mockResolvedValueOnce(memory);
  jest.mocked(pinMemory).mockResolvedValueOnce({ ...memory, entries: [{ ...saved, pinned: true, revision: 6 }] });
  jest.mocked(updateMemory).mockResolvedValueOnce({
    ...memory, entries: [{ ...saved, text: "Tea only", pinned: true, revision: 7 }],
  });
  jest.mocked(removeMemory).mockResolvedValueOnce({ ...memory, entries: [] });
  await replay(client);
  const restored = hydrated();
  await replay(restored);
  await replay(restored);
  await replay(restored);
  expect(pinMemory).toHaveBeenCalledWith(83, true, 5);
  expect(updateMemory).toHaveBeenCalledWith(83, "Tea only", 6);
  expect(removeMemory).toHaveBeenCalledWith(83, 7);
  expect(fetchMemories).not.toHaveBeenCalled();
  expect(memories.cached(restored)?.entries).toEqual(second.entries);
});

test("a duplicate add cannot redirect a queued deletion to another device's memory", async () => {
  const client = hydrated();
  await memories.write(client, { op: { type: "add", text: saved.text } });
  await memories.write(client, { op: { type: "remove", index: -1 } });
  jest.mocked(addMemory).mockResolvedValueOnce({ ...memory, notice: "duplicate" });
  await replay(client);
  await expect(replay(client)).rejects.toThrow("changed on another device");
  expect(removeMemory).not.toHaveBeenCalled();
});

test("an editor opened before refresh cannot overwrite the newer cached revision", async () => {
  const client = hydrated();
  client.setQueryData(queryKeys.memories, memory);
  await expect(memories.write(client, {
    op: { type: "update", index: 83, text: "Tea only", expectedRevision: 4 },
    previousText: saved.text,
  })).rejects.toThrow("changed on another device");
  expect(queuedActions()).toHaveLength(0);
});

test("retry acknowledges a lost pin response without applying the edit twice", async () => {
  const client = hydrated();
  client.setQueryData(queryKeys.memories, memory);
  await memories.write(client, { op: { type: "pin", index: 83, pinned: true } });
  putLocal("outbox", [{ ...queuedActions()[0], attempts: 2 }]);
  const server = { ...memory, entries: [{ ...saved, revision: 6, pinned: true }] };
  jest.mocked(fetchMemories).mockResolvedValueOnce(server);
  await replay(client);
  expect(pinMemory).not.toHaveBeenCalled();
  expect(memories.cached(client)).toEqual(server);
});

test("offline history changes are independent of failed facts and skip obsolete opt-ins", async () => {
  const client = hydrated();
  client.setQueryData(queryKeys.memories, { ...memory, historyEnabled: false });
  await memories.write(client, { op: { type: "pin", index: 83, pinned: true } });
  await memories.write(client, { op: { type: "history", enabled: true } });
  await memories.write(client, { op: { type: "history", enabled: false } });
  const [pin, enable, disable] = queuedActions();
  expect(pin.op).not.toMatchObject({ entity: "settings:memories:history" });
  expect(disable.op).toMatchObject({ entity: "settings:memories:history" });
  putLocal("outbox", [enable, disable, { ...pin, failure: { message: "Conflict" } }]);
  jest.mocked(setHistoryEnabled).mockResolvedValueOnce({ ...memory, historyEnabled: false });
  await replay(client);
  await replay(client);
  expect(setHistoryEnabled).toHaveBeenCalledTimes(1);
  expect(setHistoryEnabled).toHaveBeenCalledWith(false);
  expect(memories.cached(client)).toMatchObject({ historyEnabled: false, entries: [{ ...saved, pinned: true }] });
});

test.each([{ index: 84 }, { revision: 6 }, { pinned: true }])(
  "clear refuses a changed memory even with identical text: %p", async (changed) => {
    const client = hydrated();
    client.setQueryData(queryKeys.memories, memory);
    await memories.write(client, { op: { type: "clear" }, expected: memory.entries });
    jest.mocked(fetchMemories).mockResolvedValueOnce({ ...memory, entries: [{ ...saved, ...changed }] });
    await expect(replay(client)).rejects.toThrow("changed on another device");
    expect(clearMemories).not.toHaveBeenCalled();
  },
);

test("switching accounts during legacy preflight stops the write", async () => {
  const client = hydrated();
  client.setQueryData(queryKeys.memories, { ...memory, entries: [{ ...saved, revision: undefined }] });
  await memories.write(client, { op: { type: "remove", index: 83 } });
  jest.mocked(fetchMemories).mockResolvedValueOnce(memory);
  const task = replay(client);
  mockScope = {};
  await expect(task).rejects.toThrow("Account changed.");
  expect(removeMemory).not.toHaveBeenCalled();
});

test("a skill toggle survives an older create acknowledgement", async () => {
  const client = hydrated();
  const id = "temp:skill";
  const body = { title: "Draft", slug: "draft", description: "", markdown: "Write", enabled: true };
  const { skills: [row] } = await skills.write(client, { op: "save", id, body });
  await skills.write(client, { op: "toggle", id, enabled: false });
  jest.mocked(createSkillRequest).mockResolvedValueOnce({ ...row, id: "skill" });
  jest.mocked(setSkillEnabledRequest).mockResolvedValueOnce({ ...row, id: "skill", enabled: false });
  await replay(client);
  expect(skills.cached(client)?.skills[0]).toMatchObject({ id: "skill", enabled: false });
  await replay(client);
  expect(setSkillEnabledRequest).toHaveBeenCalledWith("skill", false);
});

test("custom agents get real chat IDs and dependent routines target the remapped agent", async () => {
  const client = hydrated();
  const id = "temp:agent";
  const [agent] = await agents.write(client, {
    op: "create", id, body: { projectId: "p", name: "Tester" }, projectName: "Project",
  });
  await changeAgentConfig(client, id, { section: "routines", name: "Check", cron: "0 9 * * *", prompt: "Check" });
  expect(agent.chatId).toBe("");
  jest.mocked(createCustomAgentRequest).mockResolvedValueOnce({ ...agent, id: "server", chatId: "chat" });
  await replay(client);
  expect(agents.cached(client)?.[0].chatId).toBe("chat");
  await replay(client);
  expect(upsertCustomAgentRoutineRequest).toHaveBeenCalledWith("server", expect.objectContaining({ name: "Check" }));
});

test("retrying a lost agent routine response adopts the existing schedule", async () => {
  const client = hydrated();
  const routine = { name: "Check", cron: "0 9 * * *", prompt: "Check" };
  await changeAgentConfig(client, "a", { section: "routines", ...routine });
  putLocal("outbox", [{ ...queuedActions()[0], attempts: 2 }]);
  const saved = {
    ...routine, id: "server", timezone: "UTC", enabled: true, lastRunAt: null,
    createdAt: "2026-12-15", updatedAt: "2026-12-15",
  };
  jest.mocked(fetchCustomAgentConfig).mockResolvedValueOnce({
    memories: [], skills: [], routines: [saved], integrations: [],
  });
  await replay(client);
  expect(upsertCustomAgentRoutineRequest).not.toHaveBeenCalled();
  expect(client.getQueryData(configKey("a"))).toMatchObject({ routines: [saved] });
});

test("a deleted agent cannot start a pending routine", async () => {
  const client = hydrated();
  await changeAgentConfig(client, "a", { section: "routines", name: "Check", cron: "0 9 * * *", prompt: "Check" });
  client.setQueryData(queryKeys.customAgents, []);
  await replay(client);
  expect(upsertCustomAgentRoutineRequest).not.toHaveBeenCalled();
});

test("integration grants are not persisted and stale account responses are ignored", async () => {
  const client = hydrated();
  const config = { memories: [], routines: [], skills: [], integrations: [{ connectionId: "test" }] };
  jest.mocked(fetchCustomAgentConfig).mockResolvedValue(config as never);
  await syncAgentConfig(client, "a", new AbortController().signal);
  expect(client.getQueryData(configKey("a"))).not.toHaveProperty("integrations");
  const task = syncAgentConfig(client, "b", new AbortController().signal);
  mockScope = {};
  await task;
  expect(client.getQueryData(configKey("b"))).toBeUndefined();
});

test("preference replay sends only the edited fields, never cached push approval", async () => {
  const client = hydrated();
  await coder.write(client, { prMode: "draft" });
  expect(JSON.stringify(queuedActions())).not.toContain("pushApproval");
  jest.mocked(updateCoderSettings).mockResolvedValueOnce(coder.cached(client)!);
  await replay(client);
  expect(updateCoderSettings).toHaveBeenCalledWith({ prMode: "draft" });
});

test("an aborted refresh does no work", async () => {
  const controller = new AbortController();
  controller.abort();
  await syncSettings(controller.signal, hydrated());
  expect(fetchMemories).not.toHaveBeenCalled();
});

test("offline refresh skips pending profile, feed and schedule edits but seeds jobs", async () => {
  const client = hydrated();
  putLocal("outbox", [
    { op: { kind: "profile:update", payload: { displayName: "New name" } } },
    { op: { kind: "feed:card-patch", id: "c", action: "dismiss" } },
  ]);
  await schedules.write(client, { op: "save", id: "temp:brief", body: schedule });
  jest.mocked(listChats).mockResolvedValueOnce({ chats: [], nextCursor: null });
  await syncSettings(new AbortController().signal, client);
  expect(fetchAutomations).not.toHaveBeenCalled();
  expect(fetchProfile).not.toHaveBeenCalled();
  expect(fetchFeed).not.toHaveBeenCalled();
  expect(client.getQueryData(queryKeys.jobs)).toEqual({
    pages: [{ chats: [], nextCursor: null }], pageParams: [null],
  });
});

test("a stale refresh cannot replace a local change made while downloading", async () => {
  const client = hydrated();
  jest.mocked(fetchAutomations).mockResolvedValueOnce([]);
  const loading = schedules.sync(new AbortController().signal, client);
  const rows = await schedules.write(client, { op: "save", id: "temp:brief", body: schedule });
  await loading;
  expect(client.getQueryData(queryKeys.automations)).toEqual(rows);
});

test("replay refuses to clear memories added on another device", async () => {
  const client = hydrated();
  await memories.write(client, { op: { type: "clear" }, expected: ["old"] });
  jest.mocked(fetchMemories).mockResolvedValueOnce({
    entries: [{ index: 2, text: "new" }], recallLimit: 4000, recallCharacters: 3,
  });
  await expect(replay(client)).rejects.toThrow("changed on another device");
  expect(clearMemories).not.toHaveBeenCalled();
});

test("push approvals cannot be queued even from a malformed preference patch", async () => {
  const client = hydrated();
  await expect(coder.write(client, { pushApproval: "auto" } as never)).rejects.toThrow("live connection");
  expect(queuedActions()).toHaveLength(0);
});
