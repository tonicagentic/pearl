import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { formatScheduleSummary } from "../../../lib/automations/schedule";
import {
  DEFAULT_AGENT_MARK_ACCENT, DEFAULT_AGENT_MARK_BROWS, DEFAULT_AGENT_MARK_GAZE,
  DEFAULT_AGENT_MARK_SHAPE, DEFAULT_AGENT_MARK_TALK,
} from "../../../lib/custom-agents/mark";
import { applyMemoryOp, recallCharacterCount, type MemoryOp } from "../../../lib/memory/file-document";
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
  addMemory, clearMemories, fetchMemories, removeMemory, updateMemory,
  type MemorySnapshot,
} from "../memory-client";
import { isTempId } from "../offline-mutation-queue";
import { fetchProfile } from "../profile-client";
import { queryKeys } from "../query-client";
import {
  createSkillRequest, deleteSkillRequest, fetchSkills, setSkillEnabledRequest,
  updateSkillRequest, type SkillDto, type SkillFormInput, type SkillsPayload,
} from "../skills-client";
import { hasPendingCore } from "./actions";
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

// The server's monotonic indexes survive removals but are not predictable for
// local adds. Negative indexes are local only; resolve against the exact text
// acknowledged by the preceding write, never a guessed server index.
type MemoryChange = { op: MemoryOp; previousText?: string; expected?: string[] };

export const memories = manualResource<MemorySnapshot, MemoryChange, MemorySnapshot>({
  key: queryKeys.memories,
  load: fetchMemories,
  optimistic(current, { op }) {
    const entries = current?.entries ?? [];
    const { file, notice } = applyMemoryOp({
      entries, lastAllocatedIndex: Math.max(-1, ...entries.map((entry) => entry.index)),
    }, op);
    if (notice) throw new Error(notice === "duplicate" ? "That memory is already saved." : "Memory not found.");
    const next = file.entries.map((entry) =>
      op.type === "add" && entry.index === file.lastAllocatedIndex
        ? { ...entry, index: Math.min(0, ...entries.map((item) => item.index)) - 1 }
        : entry,
    );
    return { entries: next, recallCharacters: recallCharacterCount(next), recallLimit: current?.recallLimit ?? 4000 };
  },
  async request({ op, previousText, expected }, pending) {
    const scope = currentStore();
    if (op.type === "add") return addMemory(op.text);
    if (op.type === "clear") {
      if (pending) {
        const { entries } = await fetchMemories();
        if (scope !== currentStore()) throw new Error("Account changed.");
        if (entries.some((entry) => !expected?.includes(entry.text))) {
          throw new Error("Memories changed on another device. Review them before clearing.");
        }
      }
      return clearMemories();
    }
    let index = op.index;
    if (index < 0) {
      const server = await fetchMemories();
      if (scope !== currentStore()) throw new Error("Account changed.");
      const found = server.entries.find((entry) => entry.text === previousText);
      if (!found) {
        if (op.type === "remove") return server;
        throw new Error("That memory changed before it could sync.");
      }
      index = found.index;
    }
    return op.type === "remove" ? removeMemory(index) : updateMemory(index, op.text);
  },
  reconcile: (current, _, result, latest) => latest || !current ? result : current,
});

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
