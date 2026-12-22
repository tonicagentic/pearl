import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { formatScheduleSummary } from "../../../lib/automations/schedule";
import {
  DEFAULT_AGENT_MARK_ACCENT, DEFAULT_AGENT_MARK_BROWS, DEFAULT_AGENT_MARK_GAZE,
  DEFAULT_AGENT_MARK_SHAPE, DEFAULT_AGENT_MARK_TALK,
} from "../../../lib/custom-agents/mark";
import {
  applyMemoryOp, MEMORY_RECALL_CHARACTER_LIMIT, normalizeMemoryText, recallCharacterCount, type MemoryOp,
} from "../../../lib/memory/file-document";
import { privateFact } from "../../../lib/memory/facts";
import {
  createAutomationRequest, deleteAutomationRequest, fetchAutomations,
  updateAutomationRequest, type AutomationDto, type AutomationWriteBody,
} from "../automations-client";
import {
  archiveCapability, fetchCapabilities, saveCapability, updateCapability,
  type CapabilityDto, type CapabilityInput,
} from "../capabilities-client";
import { listChats } from "../chats-client";
import {
  fetchCoderSettings, updateCoderSettings, type CoderSettings, type CoderSettingsPatch,
} from "../coder-settings-client";
import { DEFAULT_SANDBOX_SETTINGS, type SandboxSettings, type SandboxSettingsPatch } from "../../../lib/sandbox/settings";
import { fetchSandboxSettings, updateSandboxSettings } from "../sandbox-settings-client";
import { DEFAULT_CODER_SETTINGS } from "../../../lib/coder/settings";
import {
  createCustomAgentRequest, deleteCustomAgentRequest, fetchCustomAgents,
  updateCustomAgentRequest, type CustomAgentDto,
} from "../custom-agents-client";
import { fetchFeed } from "../feed-client";
import {
  addMemory, clearMemories, fetchMemories, pinMemory, removeMemory, setHistoryEnabled,
  updateMemory, type MemoryEntry, type MemorySnapshot,
} from "../memory-client";
import { isTempId } from "../offline-mutation-queue";
import { fetchProfile } from "../profile-client";
import { queryKeys } from "../query-client";
import {
  createSkillRequest, deleteSkillRequest, fetchSkills, setSkillEnabledRequest,
  updateSkillRequest, type SkillDto, type SkillFormInput, type SkillsPayload,
} from "../skills-client";
import { hasPendingAction, hasPendingCore } from "./actions";
import { syncAgentConfig } from "./agent-config";
import { reconcileHistory } from "./history";
import { currentStore } from "./store";
import { manualResource, reconcileRow, remapRow } from "./manual-resource";

type ScheduleChange =
  | { op: "save"; id: string; body: AutomationWriteBody }
  | { op: "toggle"; id: string; enabled: boolean }
  | { op: "delete"; id: string };

export const schedules = manualResource<readonly AutomationDto[], ScheduleChange, AutomationDto | null>({
  key: queryKeys.automations,
  core: "automation",
  load: fetchAutomations,
  optimistic(rows = [], change) {
    const { id } = change;
    if (change.op === "delete") return rows.filter((row) => row.id !== id);
    if (change.op === "toggle") {
      return rows.map((row) => row.id === id ? { ...row, enabled: change.enabled } : row);
    }
    const now = new Date().toISOString();
    const body = change.body;
    const row: AutomationDto = {
      id, createdAt: now, eveScheduleName: "", lastChatId: null, enabled: true,
      notifyEmail: true, notifyPush: true, triggerConfig: {}, timezone: "UTC",
      ...rows.find((item) => item.id === id),
      ...body,
      scheduleSummary: formatScheduleSummary(body.triggerKind, body.triggerConfig, body.timezone ?? "UTC"),
      updatedAt: now,
    };
    return reconcileRow(rows, id, row, true);
  },
  async request(change, pending, retry) {
    const { id } = change;
    const desired = pending?.find((row) => row.id === id);
    // Never activate an offline draft that has since been removed or paused.
    if (pending && !desired && change.op !== "delete") {
      // A lost response may mean the schedule already exists. Recover its
      // ID for the queued delete, creating it disabled if it never arrived.
      if (retry && change.op === "save" && isTempId(id)) {
        return createAutomationRequest({ ...change.body, enabled: false, mutationId: id });
      }
      return null;
    }
    if (change.op === "delete") {
      if (!isTempId(id)) await deleteAutomationRequest(id);
      return null;
    }
    if (change.op === "toggle") {
      return updateAutomationRequest(id, { enabled: desired?.enabled ?? change.enabled });
    }
    const body = desired ? {
      name: desired.name, instructions: desired.instructions,
      triggerKind: desired.triggerKind, triggerConfig: desired.triggerConfig,
      timezone: desired.timezone, notifyEmail: desired.notifyEmail,
      notifyPush: desired.notifyPush, enabled: desired.enabled,
    } : change.body;
    return isTempId(id) ? createAutomationRequest({ ...body, mutationId: id }) : updateAutomationRequest(id, body);
  },
  reconcile: (rows, { id }, result, latest) => reconcileRow(rows, id, result, latest),
  remap: remapRow,
});

type SkillChange =
  | { op: "save"; id: string; body: SkillFormInput }
  | { op: "toggle"; id: string; enabled: boolean }
  | { op: "delete"; id: string };

export const skills = manualResource<SkillsPayload, SkillChange, SkillDto | null>({
  key: queryKeys.skills,
  load: fetchSkills,
  optimistic({ skills: rows } = { skills: [] }, change) {
    const { id } = change;
    if (change.op === "delete") return { skills: rows.filter((row) => row.id !== id) };
    if (change.op === "toggle") {
      return { skills: rows.map((row) => row.id === id ? { ...row, enabled: change.enabled } : row) };
    }
    const now = new Date().toISOString();
    const row: SkillDto = {
      id, createdAt: now, source: "custom", files: {}, registryName: null,
      ...rows.find((item) => item.id === id), ...change.body, updatedAt: now,
    };
    return { skills: reconcileRow(rows, id, row, true) };
  },
  async request(change) {
    const { id } = change;
    if (change.op === "delete") {
      await deleteSkillRequest(id);
      return null;
    }
    if (change.op === "toggle") return setSkillEnabledRequest(id, change.enabled);
    return isTempId(id) ? createSkillRequest({ ...change.body, mutationId: id }) : updateSkillRequest(id, change.body);
  },
  reconcile: (current, { id }, row, latest) => ({
    skills: reconcileRow(current?.skills, id, row, latest),
  }),
  remap: remapRow,
});

type CapabilityChange = { id: string; body: CapabilityInput } | { id: string; archive: true };

export const capabilities = manualResource<readonly CapabilityDto[], CapabilityChange, CapabilityDto>({
  key: queryKeys.capabilities,
  load: () => fetchCapabilities(true),
  optimistic(rows = [], change) {
    const { id } = change;
    if ("archive" in change) {
      return rows.map((row) => row.id === id ? { ...row, status: "archived" } : row);
    }
    const now = new Date().toISOString();
    const row: CapabilityDto = {
      createdAt: now, audience: null, notes: null, proof: null, status: "active", projectId: null,
      ...rows.find((item) => item.id === id), ...change.body, id, updatedAt: now,
    };
    return reconcileRow(rows, id, row, true);
  },
  request(change) {
    if ("archive" in change) return archiveCapability(change.id);
    return isTempId(change.id) ? saveCapability(change.body) : updateCapability(change.id, change.body);
  },
  reconcile: (rows, { id }, result, latest) => reconcileRow(rows, id, result, latest),
  remap: remapRow,
});

type AgentChange =
  | { op: "create"; id: string; body: Parameters<typeof createCustomAgentRequest>[0]; projectName: string | null }
  | { op: "edit"; id: string; body: { name: string; instructions: string } }
  | { op: "delete"; id: string };

export const agents = manualResource<readonly CustomAgentDto[], AgentChange, CustomAgentDto | null>({
  key: queryKeys.customAgents,
  load: () => fetchCustomAgents(),
  optimistic(rows = [], change) {
    const { id } = change;
    const now = new Date().toISOString();
    if (change.op === "delete") return rows.filter((row) => row.id !== id);
    if (change.op === "edit") {
      return rows.map((row) => row.id === id ? { ...row, ...change.body, updatedAt: now } : row);
    }
    const row: CustomAgentDto = {
      id, createdAt: now, updatedAt: now, projectName: change.projectName, role: "member",
      chatId: "", chatTitle: change.body.name, accent: DEFAULT_AGENT_MARK_ACCENT,
      markShape: DEFAULT_AGENT_MARK_SHAPE, markTalk: DEFAULT_AGENT_MARK_TALK,
      markBrows: DEFAULT_AGENT_MARK_BROWS, markGaze: DEFAULT_AGENT_MARK_GAZE,
      ...change.body, instructions: change.body.instructions ?? "",
    };
    return [row, ...rows];
  },
  async request(change) {
    if (change.op === "delete") {
      await deleteCustomAgentRequest(change.id);
      return null;
    }
    if (change.op === "edit") return updateCustomAgentRequest(change.id, change.body);
    return createCustomAgentRequest({ ...change.body, mutationId: change.id });
  },
  reconcile(rows, { id }, result, latest) {
    return reconcileRow(rows, id, result, latest).map((row) =>
      result && row.id === result.id
        ? { ...row, chatId: result.chatId, projectId: result.projectId, projectName: result.projectName }
        : row,
    );
  },
  remap: remapRow,
});

// Keep receipts in the encrypted optimistic snapshot until the queue drains.
// A follow-up edit uses the exact index and revision acknowledged by our own
// preceding write, even across a restart. Never rebind by text on a later GET.
type MemoryReceipt = Pick<MemoryEntry, "index" | "revision">;
type LocalMemory = MemorySnapshot & {
  lastLocalIndex?: number;
  receipts?: Record<number, MemoryReceipt>;
};
type MemoryChange = {
  op: MemoryOp;
  id?: "history";
  previousText?: string;
  previousPinned?: boolean;
  expected?: MemoryEntry[] | string[]; // Older outboxes captured only text.
  localIndex?: number;
};
const memoryEntity = `settings:${queryKeys.memories.join(":")}`;

function memoryConflict(): never {
  throw new Error("Memories changed on another device. Review them before trying again.");
}

function checkClear(entries: MemoryEntry[], expected: MemoryChange["expected"], receipts?: LocalMemory["receipts"]) {
  if (!expected || entries.length !== expected.length) memoryConflict();
  const byIndex = new Map(entries.map((entry) => [entry.index, entry]));
  for (const before of expected) {
    if (typeof before === "string") memoryConflict();
    const { index, revision } = receipts?.[before.index] ?? before;
    const now = byIndex.get(index);
    if (!now || now.text !== before.text || !!now.pinned !== !!before.pinned ||
        (revision !== undefined && now.revision !== revision)) memoryConflict();
  }
}

const memoryResource = manualResource<LocalMemory, MemoryChange, MemorySnapshot>({
  key: queryKeys.memories,
  load: fetchMemories,
  optimistic(current, { op, localIndex }) {
    const entries = current?.entries ?? [];
    const base = {
      entries,
      lastLocalIndex: localIndex ?? current?.lastLocalIndex,
      receipts: current?.receipts,
      historyEnabled: current?.historyEnabled,
      recallLimit: current?.recallLimit ?? MEMORY_RECALL_CHARACTER_LIMIT,
    };
    if (op.type === "history") {
      return { ...base, historyEnabled: op.enabled, recallCharacters: current?.recallCharacters ?? 0 };
    }
    const { file, notice } = applyMemoryOp({
      entries, lastAllocatedIndex: entries.reduce((max, entry) => Math.max(max, entry.index), -1),
    }, op, { recallCharacters: Infinity, documentBytes: Infinity });
    if (notice) throw new Error(notice === "duplicate" ? "That memory is already saved." : "Memory not found.");
    const next = file.entries.map((entry) =>
      localIndex !== undefined && entry.index === file.lastAllocatedIndex
        ? { ...entry, index: localIndex }
        : entry,
    );
    const pinned = next.filter((entry) => entry.pinned);
    const recallCharacters = pinned.length ? recallCharacterCount(pinned) : 0;
    return { ...base, entries: next, recallCharacters };
  },
  async request({ op, previousText, previousPinned, expected }, pending, retry) {
    const scope = currentStore();
    async function refresh() {
      const server = await fetchMemories();
      if (scope !== currentStore()) throw new Error("Account changed.");
      return server;
    }
    if (op.type === "add") return addMemory(op.text, op.pinned);
    if (op.type === "history") {
      // Don't briefly opt in if the user changed their mind before reconnecting.
      if (op.enabled && pending?.historyEnabled === false) return pending;
      return setHistoryEnabled(op.enabled);
    }
    if (op.type === "clear") {
      const server = await refresh();
      if (!server.entries.length) return server;
      checkClear(server.entries, expected, pending?.receipts);
      return clearMemories(server.version);
    }
    const receipt = pending?.receipts?.[op.index];
    const index = receipt?.index ?? op.index;
    if (index < 0) memoryConflict();
    let revision = receipt?.revision ?? op.expectedRevision;
    // Legacy caches have no token. Verify their original contents, then use
    // the server's token for the race between the read and the write.
    if (revision === undefined || retry) {
      const server = await refresh();
      const found = server.entries.find((entry) => entry.index === index);
      if (!found) {
        if (op.type === "remove") return server;
        memoryConflict();
      }
      const applied = (op.type === "update" && found.text === normalizeMemoryText(op.text) &&
        !!found.pinned === !!previousPinned) ||
        (op.type === "pin" && !!found.pinned === op.pinned && found.text === previousText);
      if (retry && applied && (revision === undefined || found.revision === revision + 1)) return server;
      if (found.text !== previousText || !!found.pinned !== !!previousPinned ||
          (revision !== undefined && revision !== found.revision)) memoryConflict();
      revision = found.revision;
    }
    if (op.type === "remove") return removeMemory(index, revision);
    if (op.type === "pin") return pinMemory(index, op.pinned, revision);
    return updateMemory(index, op.text, revision);
  },
  reconcile(current, { op, localIndex }, result, latest) {
    // A failed fact edit must not block a history opt-out. Each queue owns
    // only its part of the snapshot while the other queue is pending.
    if (!current) return result;
    if (op.type === "history") {
      if (!latest) return current;
      return hasPendingAction(memoryEntity) ? { ...current, historyEnabled: result.historyEnabled } : result;
    }
    if (latest) {
      return hasPendingAction(`${memoryEntity}:history`) ? { ...result, historyEnabled: current.historyEnabled } : result;
    }
    if (op.type === "clear" || op.type === "remove" || result.notice) return current;
    const key = op.type === "add" ? localIndex : op.index;
    if (key === undefined) return current;
    const index = current.receipts?.[key]?.index ?? key;
    const text = op.type === "add" ? normalizeMemoryText(op.text) : undefined;
    const saved = result.entry ?? (text === undefined
      ? result.entries.find((entry) => entry.index === index)
      : result.entries.find((entry) => entry.text === text && !entry.projectId));
    if (!saved) return current;
    const receipt = { index: saved.index, revision: saved.revision };
    return { ...current, receipts: { ...current.receipts, [key]: receipt } };
  },
});

export const memories = {
  ...memoryResource,
  async write(client: QueryClient, change: MemoryChange) {
    const current = memoryResource.cached(client);
    const { op } = change;
    if ((op.type === "add" || op.type === "update") && privateFact(normalizeMemoryText(op.text))) {
      throw new Error("Use your Account profile for identity details. Don’t save sensitive information or secrets in memory.");
    }
    if (op.type === "add") {
      const last = current?.lastLocalIndex ?? current?.entries.reduce((min, entry) => Math.min(min, entry.index), 0) ?? 0;
      return memoryResource.write(client, { op, localIndex: last - 1 });
    }
    if (op.type === "history") return memoryResource.write(client, { op, id: "history" });
    if (op.type === "clear") {
      const expected = change.expected ?? current?.entries;
      if (current) checkClear(current.entries, expected);
      return memoryResource.write(client, { op, expected });
    }
    const entry = current?.entries.find((item) => item.index === op.index);
    if (!entry || (op.expectedRevision !== undefined && op.expectedRevision !== entry.revision) ||
        (change.previousText !== undefined && change.previousText !== entry.text) ||
        (change.previousPinned !== undefined && change.previousPinned !== !!entry.pinned)) memoryConflict();
    return memoryResource.write(client, {
      op: { ...op, expectedRevision: entry.revision },
      previousText: entry.text,
      previousPinned: !!entry.pinned,
    });
  },
};

export function readProfile({ client }: { client: QueryClient }) {
  const cached = client.getQueryData<Awaited<ReturnType<typeof fetchProfile>>>(queryKeys.profile);
  return hasPendingCore("profile") && cached !== undefined ? cached : fetchProfile();
}

// Push approval changes use a separate, online-only path. Construct each
// replay payload explicitly to avoid forwarding unexpected fields.
type CoderPatch = Omit<CoderSettingsPatch, "pushApproval">;
export const coder = manualResource<CoderSettings, CoderPatch, CoderSettings>({
  key: ["coder-preferences"],
  prepare(patch) {
    if (Object.keys(patch).some((key) => !["modelMode", "prMode", "defaultRepo"].includes(key))) {
      throw new Error("App permissions require a live connection.");
    }
    return patch;
  },
  load: fetchCoderSettings,
  optimistic: (current = DEFAULT_CODER_SETTINGS, patch) => ({ ...current, ...patch }),
  request: ({ modelMode, prMode, defaultRepo }) => updateCoderSettings({ modelMode, prMode, defaultRepo }),
  reconcile: (current, _, result, latest) => latest || !current ? result : current,
});

export const sandbox = manualResource<SandboxSettings, SandboxSettingsPatch, SandboxSettings>({
  key: ["sandbox-preferences"],
  prepare(patch) {
    if (Object.keys(patch).some((key) => !Object.hasOwn(DEFAULT_SANDBOX_SETTINGS, key))) {
      throw new Error("Unsupported sandbox setting.");
    }
    return patch;
  },
  load: fetchSandboxSettings,
  optimistic: (current = DEFAULT_SANDBOX_SETTINGS, patch) => ({ ...current, ...patch }),
  request: (patch) => updateSandboxSettings(patch),
  reconcile: (current, _, result, latest) => latest || !current ? result : current,
});

type JobsPage = Awaited<ReturnType<typeof listChats>>;

async function syncJobs(signal: AbortSignal, client: QueryClient) {
  const scope = currentStore();
  const before = client.getQueryData<InfiniteData<JobsPage, string | null>>(queryKeys.jobs);
  const pages: JobsPage[] = [];
  const pageParams: (string | null)[] = [];
  let cursor: string | null = null;
  do {
    pageParams.push(cursor);
    const page = await listChats(cursor, { mode: "durable" });
    if (signal.aborted || scope !== currentStore() || before !== client.getQueryData(queryKeys.jobs)) return;
    pages.push({ ...page, chats: reconcileHistory(page.chats) });
    cursor = page.nextCursor;
  } while (cursor && pages.length < (before?.pages.length ?? 1));
  client.setQueryData(queryKeys.jobs, { pages, pageParams });
}

export async function syncSettings(signal: AbortSignal, client: QueryClient): Promise<void> {
  if (signal.aborted) return;
  const scope = currentStore();
  async function refresh<T>(family: "profile" | "feed", load: () => Promise<T>) {
    if (hasPendingCore(family)) return;
    const key = queryKeys[family];
    const before = client.getQueryState(key)?.dataUpdateCount;
    const next = await load();
    if (!signal.aborted && scope === currentStore() && !hasPendingCore(family) && before === client.getQueryState(key)?.dataUpdateCount) {
      client.setQueryData(key, next);
    }
  }
  async function refreshAgents() {
    const rows = await agents.sync(signal, client);
    if (!rows || signal.aborted) return;
    for (const row of rows) {
      if (signal.aborted || scope !== currentStore()) return;
      if (row.role === "member") await syncAgentConfig(client, row.id, signal);
    }
  }
  const results = await Promise.allSettled([
    schedules.sync(signal, client), skills.sync(signal, client),
    capabilities.sync(signal, client), memories.sync(signal, client),
    refreshAgents(), syncJobs(signal, client),
    coder.sync(signal, client), sandbox.sync(signal, client),
    refresh("profile", fetchProfile), refresh("feed", fetchFeed),
  ]);
  if (!signal.aborted && results.some((result) => result.status === "rejected")) {
    throw new Error("Some settings could not be downloaded.");
  }
}
