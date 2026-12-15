import { onlineManager, type QueryClient } from "@tanstack/react-query";
import type { CustomAgentConfigBundle } from "../../../lib/custom-agents/template-types";
import {
  addCustomAgentMemoryRequest, deleteCustomAgentMemoryRequest,
  deleteCustomAgentRoutineRequest, deleteCustomAgentSkillRequest,
  fetchCustomAgentConfig, upsertCustomAgentRoutineRequest, upsertCustomAgentSkillRequest,
} from "../agent-templates-client";
import { createTempId, isTempId } from "../offline-mutation-queue";
import { queryKeys } from "../query-client";
import { enqueueAction, hasPendingAction, queuedActions, registerAction } from "./actions";
import { currentStore, getLocal, hasStore, transaction } from "./store";

// Integrations are live-only. Neither the cached bundle nor a replayable
// change can contain grants, credentials or connection IDs.
type Config = Omit<CustomAgentConfigBundle, "integrations">;
type Change =
  | { section: "memories"; text: string }
  | { section: "skills"; title: string; description: string; markdown: string }
  | { section: "routines"; name: string; cron: string; prompt: string }
  | { section: keyof Config; remove: string };
type Operation = { agentId: string; id: string; change: Change };
const action = "settings:agent-config";
const entity = (agentId: string, section: keyof Config) => `${action}:${agentId}:${section}`;
const sections = ["memories", "skills", "routines"] as const;
export const configKey = (id: string) => [...queryKeys.customAgents, "config", id] as const;
export const emptyConfig: Config = { memories: [], skills: [], routines: [] };

export function routinePending(id: string) {
  return hasPendingAction(entity(id, "routines"));
}

export async function syncAgentConfig(client: QueryClient, agentId: string, signal: AbortSignal) {
  if (signal.aborted || isTempId(agentId)) return;
  const scope = currentStore();
  const key = configKey(agentId);
  const before = client.getQueryState(key)?.dataUpdateCount;
  const { integrations, memories, skills, routines } = await fetchCustomAgentConfig(agentId);
  const data: Config = { memories, skills, routines };
  if (signal.aborted || currentStore() !== scope) return;
  if (before === client.getQueryState(key)?.dataUpdateCount) {
    const current = client.getQueryData<Config>(key);
    if (current) {
      for (const section of sections) {
        if (hasPendingAction(entity(agentId, section))) {
          Object.assign(data, { [section]: current[section] });
        }
      }
    }
    client.setQueryData(key, data);
  }
  return integrations;
}

function optimistic(config: Config, { change, id }: Operation): Config {
  const { section } = change;
  if ("remove" in change) {
    return { ...config, [section]: config[section].filter((row) => row.id !== id) };
  }
  const now = new Date().toISOString();
  const common = { id, createdAt: now, updatedAt: now };
  switch (change.section) {
    case "memories":
      return { ...config, memories: [...config.memories, { ...common, text: change.text }] };
    case "skills":
      return { ...config, skills: [...config.skills, {
        ...common, title: change.title, slug: change.title, description: change.description,
        markdown: change.markdown, enabled: true,
      }] };
    case "routines":
      return { ...config, routines: [...config.routines, {
        ...common, name: change.name, prompt: change.prompt, cron: change.cron,
        timezone: "UTC", enabled: true, lastRunAt: null,
      }] };
  }
}

async function send({ agentId, id, change }: Operation) {
  if ("remove" in change) {
    if (isTempId(id)) return;
    const remove = {
      memories: deleteCustomAgentMemoryRequest,
      skills: deleteCustomAgentSkillRequest,
      routines: deleteCustomAgentRoutineRequest,
    }[change.section];
    return remove(agentId, id);
  }
  switch (change.section) {
    case "memories": return addCustomAgentMemoryRequest(agentId, change.text);
    case "skills": return upsertCustomAgentSkillRequest(agentId, {
      title: change.title, slug: change.title, description: change.description, markdown: change.markdown,
    });
    case "routines": return upsertCustomAgentRoutineRequest(agentId, {
      name: change.name, cron: change.cron, prompt: change.prompt,
    });
  }
}

export async function changeAgentConfig(client: QueryClient, agentId: string, change: Change) {
  if (!sections.includes(change.section)) throw new Error("App access requires a live connection.");
  if (isTempId(agentId)) agentId = getLocal<string>(`alias:${agentId}`) ?? agentId;
  if ("remove" in change && isTempId(change.remove)) {
    change = { ...change, remove: getLocal<string>(`alias:${change.remove}`) ?? change.remove };
  }
  const id = "remove" in change ? change.remove : createTempId();
  const op = { agentId, id, change };
  if (!hasStore()) {
    if (!onlineManager.isOnline()) throw new Error("Reconnect to save changes.");
    await send(op);
    await syncAgentConfig(client, agentId, new AbortController().signal);
    return;
  }
  transaction(() => {
    enqueueAction(action, entity(agentId, change.section), op);
    client.setQueryData<Config>(configKey(agentId), (current) => optimistic(current ?? emptyConfig, op));
  });
}

registerAction<Operation>(action, async (op, mutationId, client) => {
  const scope = currentStore();
  const key = configKey(op.agentId);
  const section = op.change.section;
  const current = client.getQueryData<Config>(key);
  const agentRemoved = () => {
    const agents = client.getQueryData<readonly { id: string }[]>(queryKeys.customAgents);
    return agents && !agents.some((agent) => agent.id === op.agentId);
  };
  if (agentRemoved()) return;
  // These endpoints allocate IDs. If a prior response was lost, first look
  // for the completed create rather than scheduling the same routine twice.
  const attempt = queuedActions().find((entry) => entry.queueId === mutationId)?.attempts ?? 0;
  const { change } = op;
  let recovered;
  if (attempt > 1 && !("remove" in change)) {
    const latest = await fetchCustomAgentConfig(op.agentId);
    if (scope !== currentStore()) return;
    const unknown = (id: string) => !current?.[section].some((item) => item.id === id);
    if (change.section === "routines") {
      recovered = latest.routines.find((item) => unknown(item.id) &&
        item.name === change.name.trim() && item.cron === change.cron.trim() && item.prompt === change.prompt.trim());
    } else if (change.section === "skills") {
      recovered = latest.skills.find((item) => unknown(item.id) &&
        item.title === change.title.trim() && item.markdown === change.markdown.trim());
    } else {
      recovered = latest.memories.find((item) => unknown(item.id) && item.text === change.text.trim());
    }
  }
  // A canceled create needs no request, but a lost acknowledgement still
  // needs to remap the queued removal to the already-created server row.
  if (!recovered && !("remove" in change)) {
    const desired = client.getQueryData<Config>(key);
    if (agentRemoved() || (desired && !desired[section].some((row) => row.id === op.id))) return;
  }
  const row = recovered ?? await send(op);
  if (!row || scope !== currentStore()) return;
  client.setQueryData<Config>(key, (data) => data && ({
    ...data,
    [section]: data[section].map((item) => item.id === op.id ? row : item),
  }));
  return { tempId: op.id, serverId: row.id };
});
