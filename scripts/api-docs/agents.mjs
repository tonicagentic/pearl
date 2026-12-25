import { z } from "zod";
import { BUILTIN_SPECIALISTS } from "../../lib/builtin-specialists/catalog.ts";
import { CODER_MODEL_MODES, CODER_PR_MODES, CODER_PUSH_APPROVALS } from "../../lib/coder/settings.ts";
import { CONNECTION_IDS } from "../../lib/connections/catalog.ts";
import {
  AGENT_MARK_BROWS, AGENT_MARK_GAZES, AGENT_MARK_SHAPES, AGENT_MARK_TALKS,
} from "../../lib/custom-agents/mark.ts";
import { MAX_ENTRY_BYTES } from "../../lib/memory/file-document.ts";
import { PROFILE_FIELDS } from "../../lib/profile/validation.ts";
import { BROWSER_TIMEOUT_MINUTES, CODER_TIMEOUT_MINUTES, SANDBOX_VCPU_OPTIONS } from "../../lib/sandbox/settings.ts";
import {
  MAX_CUSTOM_MARKDOWN_LENGTH, MAX_SKILL_DESCRIPTION_LENGTH, MAX_SKILL_SLUG_LENGTH, SKILL_SLUG_PATTERN,
} from "../../lib/skills/validation.ts";
import { body, error, id, json, signedIn } from "./schema.mjs";

const str = z.string();
const nonblank = z.string().regex(/\S/);
const bool = z.boolean();
const dateTime = z.iso.datetime();
const count = z.int().nonnegative();
const revision = z.int().positive();
const connectionId = z.enum(CONNECTION_IDS);
const specialistSlug = z.enum(BUILTIN_SPECIALISTS.map(({ slug }) => slug));
const idParams = z.object({ id });
const templateParams = z.object({ slug: id });
const projectQuery = z.object({ projectId: str.optional() });
const timestamps = { createdAt: dateTime, updatedAt: dateTime };
const mutationId = z.string().regex(/^[\w:-]{1,128}$/)
  .describe("Reuse the same client mutation ID when retrying a create.");
const ok = json("Deleted", z.object({ ok: z.literal(true) }));
const signIn = error("A Pearl viewer is required.");
const durable = error("A Pearl viewer and durable storage are required.");
const unknownAgent = error("No custom agent with that ID in the viewer's account.");

const marks = {
  accent: str,
  markShape: z.enum(AGENT_MARK_SHAPES),
  markTalk: z.enum(AGENT_MARK_TALKS),
  markBrows: z.enum(AGENT_MARK_BROWS),
  markGaze: z.enum(AGENT_MARK_GAZES),
};
const customAgent = z.object({
  id, name: str, instructions: str, ...marks, projectId: id,
  projectName: str.nullable(), role: z.enum(["member", "manager"]),
  chatId: id, chatTitle: str, ...timestamps,
});
const agentResult = json("Custom agent and its chat", z.object({ agent: customAgent }));
const agentInputs = z.object({
  name: nonblank.describe("At most 80 characters after collapsing whitespace and trimming."),
  instructions: str.describe("Truncated to 20,000 characters."),
  accent: str.regex(/^\s*#[0-9A-Fa-f]{6}\s*$/).describe("Six-digit hex color; saved in uppercase."),
  markShape: z.enum([...AGENT_MARK_SHAPES, ""]),
  markTalk: z.enum([...AGENT_MARK_TALKS, ""]),
  markBrows: z.enum([...AGENT_MARK_BROWS, ""]),
  markGaze: z.enum([...AGENT_MARK_GAZES, ""]),
}).partial();
const templateSummary = z.object({
  slug: str, name: str, description: str, category: str, featured: bool, sortOrder: z.int(),
  ...marks, memoryCount: count, skillCount: count, routineCount: count,
  integrationIds: z.array(connectionId), addedAgentId: id.nullable(), addedChatId: id.nullable(),
});
const skillFields = { slug: str, title: str, description: str, markdown: str };
const routineFields = { name: str, cron: str, timezone: str, prompt: str };
const templateDetail = templateSummary.extend({
  instructions: str,
  memories: z.array(z.object({ text: str })),
  skills: z.array(z.object(skillFields)),
  routines: z.array(z.object(routineFields)),
  integrations: z.array(z.object({ connectionId })),
});
const agentMemory = z.object({ id, text: str, ...timestamps });
const agentSkill = z.object({ id, ...skillFields, enabled: bool, ...timestamps });
const agentRoutine = z.object({ id, ...routineFields, enabled: bool, lastRunAt: dateTime.nullable(), ...timestamps });
const agentIntegrations = z.array(z.object({ id, connectionId, createdAt: dateTime }));
const config = z.object({
  memories: z.array(agentMemory), skills: z.array(agentSkill), routines: z.array(agentRoutine),
  integrations: agentIntegrations,
});
const prefs = z.object({
  slug: specialistSlug, instructions: str, integrationsConfigured: bool, integrations: z.array(connectionId),
});
const connectionIdsInput = z.array(str).optional().describe("Unrecognized connection IDs are ignored; duplicates are removed.");

const coderSettings = z.object({
  modelMode: z.enum(CODER_MODEL_MODES),
  prMode: z.enum(CODER_PR_MODES),
  pushApproval: z.enum(CODER_PUSH_APPROVALS),
  defaultRepo: str.nullable().describe("Normalized GitHub owner/repo, or null."),
});
const coderPatch = coderSettings.partial().extend({
  defaultRepo: str.nullable().optional()
    .describe("GitHub owner/repo or a github.com repository URL. Use null or blank text to clear."),
});
const sandboxSettings = z.object({
  browserTimeoutMinutes: z.literal(BROWSER_TIMEOUT_MINUTES),
  browserVcpus: z.literal(SANDBOX_VCPU_OPTIONS),
  coderTimeoutMinutes: z.literal(CODER_TIMEOUT_MINUTES),
  coderVcpus: z.literal(SANDBOX_VCPU_OPTIONS),
});
const cacheControl = (value) => ({ schema: { type: "string", const: value } });
const retryAfter = { description: "Seconds until a retry is allowed.", schema: { type: "integer", minimum: 0 } };
const withCache = (responses, cache = "private, no-store") => Object.fromEntries(
  Object.entries(responses).map(([status, response]) => [
    status, { ...response, headers: { "Cache-Control": cacheControl(cache), ...response.headers } },
  ]),
);
const limited = { ...error("Rate limit exceeded."), headers: { "Retry-After": retryAfter } };
const connectedAgent = z.object({ id, label: str, url: z.url(), lastVerifiedAt: dateTime.nullable() });
const connectedAgents = z.array(connectedAgent);
const connectedResult = json("Saved connection and refreshed connection list", z.object({
  agent: connectedAgent, agents: connectedAgents,
}));
const sameOrigin = "If an Origin header is sent, it must match Pearl's origin.";
const connectedMutationResponses = {
  401: signIn, 403: error("The deployment is not using personal-account authentication, or Origin is not allowed."),
  429: limited,
};
const connectedUnavailable = error("This deployment cannot store connected-agent credentials.");

const memoryEntry = z.object({
  index: count, text: str, pinned: bool.optional(), source: str.optional(), revision: revision.optional(),
  projectId: id.nullish(), subject: str.optional(),
  evidence: z.array(z.object({ chatId: id, turnId: id })).optional(),
  observedAt: dateTime.optional(), confirmedAt: dateTime.optional(), expiresAt: dateTime.optional(),
  supersedesRevision: revision.optional(), inferred: bool.optional(),
});
const memorySnapshot = z.object({
  entries: z.array(memoryEntry),
  version: count.optional().describe("Durable snapshot version; omitted in local development."),
  historyEnabled: bool, recallCharacters: count, recallLimit: count,
  summary: z.object({ entryCount: count, recallPercent: z.int().min(0).max(100), overview: str, highlights: z.array(str) }),
});
const memoryText = nonblank.describe(`Trimmed, whitespace-collapsed text; limit ${MAX_ENTRY_BYTES} UTF-8 bytes after normalization.`);
const factSelector = { index: count, expectedRevision: revision.optional() };
const memoryMutation = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), text: memoryText, pinned: bool.optional() }),
  z.object({ op: z.literal("update"), ...factSelector, text: memoryText }),
  z.object({ op: z.literal("remove"), ...factSelector }),
  z.object({ op: z.literal("pin"), ...factSelector, pinned: bool }),
  z.object({ op: z.literal("clear"), expectedVersion: count.optional() }),
  z.object({ op: z.literal("history"), enabled: bool }),
  z.object({
    op: z.literal("promote"), index: count, expectedRevision: revision,
    approved: z.literal(true), before: str.nullable(), after: str,
  }),
]);
const memoryErrors = {
  400: error("Invalid memory input."),
  401: error("A non-anonymous Pearl viewer is required."),
  409: error("Memory changed; reload the snapshot before retrying."),
  500: error("Unexpected memory or Profile update failure, including a stale Profile value during promotion."),
  503: error("The memory store is unavailable."),
};
const receipt = str.describe("Opaque, account-bound import receipt. Use the latest receipt returned by Pearl.");
// The strict wire schema in import-batch.ts is private to the import service.
const importBatch = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("apply"), receipt: receipt.max(256_000),
    items: z.array(z.discriminatedUnion("type", [
      z.strictObject({ type: z.literal("memory"), text: memoryText, pinned: bool }),
      z.strictObject({
        type: z.literal("profile"), field: z.enum(PROFILE_FIELDS), approved: z.literal(true),
        before: str.max(2000).nullable(), after: str.max(2000),
      }),
    ])).min(1).max(10),
  }),
  z.strictObject({ op: z.literal("undo"), receipt: receipt.max(256_000) }),
]);
const profile = z.object(Object.fromEntries(PROFILE_FIELDS.map((field) => [field, str.nullable()])));
const importAuth = error("Memory import requires a non-anonymous viewer and a configured durable deployment.");
const importProgress = z.object({
  receipt,
  count: count.describe("Changes still recorded in the batch."),
  processed: z.int().min(0).max(10).describe("Items processed by this call, including skips."),
  skipped: z.int().min(0).max(10),
  failed: bool.describe("Processing stopped after a conflict or storage failure; earlier progress is retained."),
});

const files = z.record(str, str).describe("Package-relative paths mapped to text content.");
const userSkill = z.object({
  id, ...skillFields, files, enabled: bool, source: z.enum(["custom", "registry"]),
  registryName: str.nullable(), ...timestamps,
});
const registryHit = z.object({ name: str, title: str, description: str });
const registryPreview = z.object({
  ...skillFields, registryName: str, author: str.nullable(), files, filePaths: z.array(str),
});
const userSkillFields = z.object({
  title: nonblank,
  slug: str.trim().max(MAX_SKILL_SLUG_LENGTH).regex(SKILL_SLUG_PATTERN),
  description: nonblank.describe(`At most ${MAX_SKILL_DESCRIPTION_LENGTH} characters after trimming.`),
  markdown: nonblank.max(MAX_CUSTOM_MARKDOWN_LENGTH),
  enabled: bool.optional(),
});
const skillMutation = z.discriminatedUnion("op", [
  userSkillFields.extend({ op: z.literal("create"), mutationId: mutationId.optional() }),
  userSkillFields.partial().extend({ op: z.literal("update"), id }),
  z.object({ op: z.literal("setEnabled"), id, enabled: bool }),
  z.object({ op: z.literal("delete"), id }),
  z.object({ op: z.literal("search"), query: str.optional() }),
  z.object({ op: z.literal("preview"), registryName: nonblank }),
  z.object({ op: z.literal("install"), registryName: nonblank }),
]);

const repo = z.object({
  id: z.int(), name: str, fullName: str, private: bool, description: str.nullable(),
  htmlUrl: z.url(), updatedAt: dateTime.nullable(),
});
const repoPage = { page: revision, perPage: z.int().min(1).max(100) };
const emptyRepos = { connected: z.literal(false), repos: z.tuple([]), message: str };
const repoResult = z.union([
  z.object({ connected: z.literal(true), repos: z.array(repo), ...repoPage, hasNext: bool }),
  z.object({ ...emptyRepos, ...repoPage, hasNext: z.literal(false) }),
  z.object({ connected: z.literal(true), repos: z.array(repo), truncated: bool }),
  z.object({ ...emptyRepos, truncated: z.literal(false) }),
]);

export function registerContracts(registry) {
  const add = (tag, method, path, summary, responses, options = {}) => registry.registerPath({
    tags: [tag], method, path: `/api${path}`, summary, security: signedIn, responses, ...options,
  });

  const anonymousCatalog = [{}, ...signedIn];
  const personalized = "Supply a project ID while signed in with durable storage to populate the added-agent and chat IDs; otherwise they are null.";
  add("Agent Templates", "get", "/agent-templates", "List public agent templates", {
    200: json("Templates in directory sort order", z.object({ templates: z.array(templateSummary) })),
  }, {
    security: anonymousCatalog, request: { query: projectQuery },
    description: `${personalized} The list does not include full skill or routine bodies.`,
  });
  add("Agent Templates", "get", "/agent-templates/{slug}", "Read a public agent template", {
    200: json("Template with its instructions and configuration", z.object({ template: templateDetail })),
    404: error("Unknown template."),
  }, {
    security: anonymousCatalog, request: { params: templateParams, query: projectQuery }, description: personalized,
  });
  add("Agent Templates", "post", "/agent-templates/{slug}/add", "Add an agent from a template", {
    200: agentResult, 400: error("Missing or unknown owned project, unknown template, or copy failed."),
    401: durable, 409: error("A conflicting agent already exists in this project."),
  }, {
    request: { params: templateParams, body: body(z.object({ projectId: nonblank })) },
    description: "Copies the template into an owned project, creating a member agent and chat. An already-added template in that project returns its existing agent.",
  });

  const prefsPath = "/builtin-specialists/{slug}/prefs";
  const prefsParams = z.object({ slug: specialistSlug });
  const prefsResponses = {
    200: json("Viewer's specialist preferences", z.object({ prefs })),
    401: durable, 404: error("Unknown specialist."),
  };
  add("Built-in Specialists", "get", prefsPath, "Read specialist preferences", prefsResponses, {
    request: { params: prefsParams },
    description: "When integrationsConfigured is false, no explicit integration allowlist has been set.",
  });
  add("Built-in Specialists", "patch", prefsPath, "Update specialist preferences", {
    ...prefsResponses, 400: error("Invalid preferences or update failed."),
  }, {
    request: { params: prefsParams, body: body(z.object({ instructions: str.optional(), connectionIds: connectionIdsInput }), false) },
    description: "Omitted fields are left unchanged. Instructions are trimmed and truncated to 20,000 characters. Sending connectionIds replaces the allowlist; an empty list disables all integrations for this specialist.",
  });

  for (const [tag, path, settings, patch, applies] of [
    ["Coder Settings", "/coder-settings", coderSettings, coderPatch, "future Coder turns"],
    ["Sandbox Settings", "/sandbox-settings", sandboxSettings, sandboxSettings.partial(), "new browser or Coder sandboxes"],
  ]) {
    const responses = { 200: json("Effective per-account settings", settings), 401: durable };
    add(tag, "get", path, `Read ${tag.toLowerCase()}`, responses, {
      description: "Returns built-in defaults when no settings are stored or they cannot be read.",
    });
    add(tag, "post", path, `Update ${tag.toLowerCase()}`, {
      ...responses, 400: error("Invalid JSON or unsupported setting value."), 500: error("Settings could not be saved."),
    }, {
      request: { body: body(patch) },
      description: `Only supplied fields are updated. Saved settings apply to ${applies}.`,
    });
  }

  const connectedInput = z.object({
    label: nonblank.describe("At most 80 characters after collapsing whitespace and trimming."),
    url: nonblank.describe("Public HTTPS eve deployment base URL. A missing scheme defaults to HTTPS and query parameters are dropped."),
    token: z.string().regex(/\S/).openapi({
      writeOnly: true,
      description: "Remote agent bearer token; at most 8,192 characters after trimming. Never returned.",
    }),
  });
  const connectedPatch = connectedInput.partial().openapi({
    anyOf: ["label", "url", "token"].map((key) => ({ required: [key] })),
  });
  add("Connected Agents", "get", "/connected-agents", "List connected eve agents", withCache({
    200: json("Connections and deployment availability", z.object({ agents: connectedAgents, available: bool })),
    401: signIn, 403: error("The deployment is not using personal-account authentication."),
    429: limited, 503: error("The connected-agent list is temporarily unavailable."),
  }), {
    description: "Lists the viewer's connections. Availability indicates whether this deployment can store remote credentials. The list is limited to 60 requests per five minutes per viewer.",
  });
  add("Connected Agents", "post", "/connected-agents", "Connect an eve agent", withCache({
    ...connectedMutationResponses, 200: connectedResult,
    400: error("Invalid connection details, duplicate URL, or failed remote readiness check."),
    409: connectedUnavailable, 502: error("The connection could not be saved or reloaded."),
  }), {
    request: { body: body(connectedInput) },
    description: `${sameOrigin} The server checks that the public deployment is ready; this does not verify its bearer token. Limited to 10 attempts per five minutes per viewer.`,
  });
  add("Connected Agents", "patch", "/connected-agents/{id}", "Update a connected eve agent", withCache({
    ...connectedMutationResponses, 200: connectedResult,
    400: error("No changes supplied, invalid or duplicate connection details, or failed remote readiness check."),
    404: error("Unknown connected agent."), 409: connectedUnavailable, 502: error("The connection could not be updated or reloaded."),
  }), {
    request: { params: idParams, body: body(connectedPatch) },
    description: `${sameOrigin} Changing the deployment URL or token checks remote readiness again; it does not verify the token. Limited to 20 attempts per five minutes per viewer.`,
  });
  add("Connected Agents", "delete", "/connected-agents/{id}", "Disconnect an eve agent", withCache({
    ...connectedMutationResponses,
    200: json("Remaining connections", z.object({ agents: connectedAgents })),
    404: error("Unknown connected agent."), 502: error("The connection could not be removed or the list could not be refreshed."),
  }), {
    request: { params: idParams },
    description: `${sameOrigin} Chats referring to the removed agent revert to Pearl. Limited to 20 attempts per five minutes per viewer.`,
  });

  const customPath = "/custom-agents/{id}";
  add("Custom Agents", "get", "/custom-agents", "List custom agents", {
    200: json("Owned custom agents and their chats", z.object({ agents: z.array(customAgent) })), 401: durable,
  }, { request: { query: projectQuery }, description: "An optional project ID narrows the viewer's own list." });
  add("Custom Agents", "post", "/custom-agents", "Create a custom agent", {
    200: agentResult, 400: error("Invalid fields, unknown owned project, or create failed."),
    401: durable, 409: error("The project already has an agent with the same name."),
  }, {
    request: { body: body(agentInputs.required({ name: true }).extend({ projectId: nonblank, mutationId: mutationId.optional() })) },
    description: "Creates a member agent and its persistent chat together. Use a stable mutation ID to retry the same create in the same project. Empty mark-variant fields select the defaults.",
  });
  add("Custom Agents", "get", customPath, "Read a custom agent", {
    200: agentResult, 401: durable, 404: unknownAgent,
  }, { request: { params: idParams } });
  add("Custom Agents", "patch", customPath, "Update a custom agent", {
    200: agentResult, 400: error("Invalid fields or update failed."), 401: durable, 404: unknownAgent,
    409: error("The update reported a uniqueness conflict."),
  }, {
    request: { params: idParams, body: body(agentInputs, false) },
    description: "Omitted fields keep their values. Renaming also updates the agent's chat title; empty mark-variant fields restore the defaults.",
  });
  add("Custom Agents", "delete", customPath, "Delete a custom agent", {
    200: ok, 401: durable, 404: unknownAgent,
  }, {
    request: { params: idParams }, description: "Also removes the agent's chat, chat events, and configuration.",
  });
  add("Custom Agents", "get", `${customPath}/config`, "Read a custom agent's configuration", {
    200: json("Agent-specific memories, skills, routines, and integrations", z.object({ config })),
    401: durable, 404: unknownAgent,
  }, { request: { params: idParams } });
  add("Custom Agents", "put", `${customPath}/config`, "Replace a custom agent's integration allowlist", {
    200: json("Replacement integration allowlist", z.object({ integrations: agentIntegrations })),
    400: error("Unknown agent or replacement failed."), 401: durable,
  }, {
    request: { params: idParams, body: body(z.object({ connectionIds: connectionIdsInput }), false) },
    description: "This replaces, rather than merges, the allowlist. Omitted connectionIds or an empty array clears it; other configuration is unchanged.",
  });

  const agentMemoryResult = json("Saved agent memory", z.object({ memory: agentMemory }));
  const agentMemoryInput = body(z.object({ text: nonblank }));
  const agentMemoryDescription = "This memory belongs to the agent, not the viewer's Profile. Text is whitespace-collapsed and truncated to 2,000 characters.";
  add("Custom Agents", "post", `${customPath}/memories`, "Add a custom agent memory", {
    200: agentMemoryResult, 400: error("Unknown agent, empty memory, or save failed."), 401: durable,
  }, {
    request: { params: idParams, body: agentMemoryInput }, description: agentMemoryDescription,
  });
  add("Custom Agents", "patch", `${customPath}/memories/{memoryId}`, "Edit a custom agent memory", {
    200: agentMemoryResult, 400: error("Unknown agent, empty memory, or save failed."),
    401: durable, 404: error("Unknown memory on the specified agent."),
  }, {
    request: { params: idParams.extend({ memoryId: id }), body: agentMemoryInput }, description: agentMemoryDescription,
  });
  add("Custom Agents", "post", `${customPath}/routines`, "Save a custom agent routine", {
    200: json("Saved routine", z.object({ routine: agentRoutine })),
    400: error("Unknown agent or routine, missing required fields, or save failed."), 401: durable,
  }, {
    request: { params: idParams, body: body(z.object({
      id: str.optional(), name: nonblank, cron: nonblank,
      timezone: str.optional().default("America/Los_Angeles"), prompt: nonblank,
      enabled: bool.optional().default(true),
    })) },
    description: "Omit id to create a routine; include it to replace a routine's settings. Name, cron, timezone, and prompt are trimmed and truncated to 120, 64, 64, and 20,000 characters respectively.",
  });
  add("Custom Agents", "post", `${customPath}/skills`, "Save a custom agent skill", {
    200: json("Saved agent skill", z.object({ skill: agentSkill })),
    400: error("Unknown agent or skill, missing required fields, or save failed."), 401: durable,
  }, {
    request: { params: idParams, body: body(z.object({
      id: str.optional(), slug: nonblank, title: nonblank, description: nonblank,
      markdown: nonblank, enabled: bool.optional().default(true),
    })) },
    description: "Omit id to create a skill; include it to replace an existing skill. The slug is lowercased and whitespace becomes hyphens. Slug, title, description, and Markdown are truncated to 80, 120, 500, and 50,000 characters respectively.",
  });
  for (const [collection, noun] of [["memories", "memory"], ["routines", "routine"], ["skills", "skill"]]) {
    const key = `${noun}Id`;
    add("Custom Agents", "delete", `${customPath}/${collection}/{${key}}`, `Delete a custom agent ${noun}`, {
      200: ok, 401: durable, 404: error(`Unknown ${noun} on the specified agent.`),
      500: { description: "The agent ownership lookup or delete failed without a handler-defined JSON error." },
    }, { request: { params: idParams.extend({ [key]: id }) } });
  }

  add("Memory", "get", "/memory", "Read the viewer's saved memory", {
    200: json("Memory snapshot", memorySnapshot), ...memoryErrors,
  }, { description: "Returns the viewer's owned facts. The model uses a scoped subset, not the full list." });
  add("Memory", "post", "/memory", "Change a memory or history preference", {
    200: json("Updated memory snapshot and mutation outcome", memorySnapshot.extend({
      notice: z.enum(["duplicate", "missing"]).nullable(), entry: memoryEntry.optional(),
    })),
    ...memoryErrors,
  }, {
    request: { body: body(memoryMutation) },
    description: "Use expectedRevision for fact edits and expectedVersion for clear to guard against stale data. Duplicate or missing facts can return a notice inside HTTP 200. Promote requires a reviewed legacy fact and its current revision; Pearl derives the Profile field from the fact, saves the reviewed value, then removes the original fact.",
  });
  add("Memory", "get", "/memory/import", "Start a reviewed memory import", withCache({
    200: json("Current Profile fields and a new import receipt", z.object({ profile, receipt })),
    401: importAuth, 503: error("Could not load Profile."),
  }), { description: "Starts a fresh import. Profile fields without a saved value are null." });
  add("Memory", "post", "/memory/import", "Apply or undo a reviewed memory-import batch", withCache({
    200: json("Batch progress and replacement receipt", importProgress), 401: importAuth,
    400: error("Invalid JSON, batch, receipt, or account context."), 415: error("Expected application/json."),
  }), {
    request: { body: body(importBatch) },
    description: "Apply accepts 1–10 reviewed items; undo reverses up to 10 recorded changes at a time. Stale or duplicate items can be skipped. If failed is true, the returned receipt preserves successful progress for subsequent calls. Undo skips entries that have since been edited.",
  });

  add("Skills", "get", "/skills", "List the viewer's saved skills", {
    200: json("Viewer and saved skills", z.object({
      viewer: z.object({ id, name: str, email: str }), skills: z.array(userSkill),
    })),
    401: durable,
  });
  add("Skills", "post", "/skills", "Manage saved skills or browse published skills", {
    200: json("Result selected by op", z.union([
      z.object({ skill: userSkill }),
      z.object({ ok: z.literal(true) }),
      z.object({ items: z.array(registryHit), total: count, hasMore: bool }),
      z.object({ preview: registryPreview }),
    ])),
    400: error("Invalid operation or skill, missing skill, or registry request failed."), 401: durable,
  }, {
    request: { body: body(skillMutation) },
    description: "Create, update, setEnabled, and install return a skill; delete returns ok. Search returns the first 20 registry results and pagination metadata (this route does not accept an offset); preview returns the package without installing it. Built-in skill names cannot be overridden.",
  });

  add("Repositories", "get", "/repos", "List repositories visible to the viewer's GitHub grant", withCache({
    200: json("Paginated result or full catalog, including disconnected results", repoResult),
    401: signIn, 502: error("GitHub repository listing failed."),
  }), {
    request: { query: z.object({
      all: str.optional().describe("Set to 1, true, or yes for a full catalog; other values use pagination."),
      page: z.int().positive().optional().default(1),
      per_page: z.int().positive().optional().default(30).describe("Capped at 100."),
    }) },
    description: "Sorted by most recent push. Invalid or nonpositive pagination parameters fall back to their defaults. A missing or rejected GitHub connection returns connected: false and a message inside HTTP 200. Full-catalog mode ignores page parameters and caps the result at 2,000 repositories; check truncated.",
  });

  add("Speech", "post", "/speech", "Generate pronunciation audio", withCache({
    200: {
      description: "MP3 audio bytes",
      content: { "audio/mpeg": { schema: { type: "string", format: "binary" } } },
      headers: { "Cache-Control": cacheControl("private, max-age=3600"), "X-Speech-Model": { schema: { type: "string" } } },
    },
    400: error("Invalid JSON or text missing or too long."),
    401: signIn, 403: error("Anonymous viewers cannot generate speech."),
    402: json("Billing access blocked", z.object({
      error: z.string(),
      reason: z.enum(["unpaid", "payment_failed", "cap_reached", "trial_cap_reached", "guest_limit_reached", "billing_misconfigured"]).nullable(),
    })),
    429: limited, 502: error("The speech provider is unavailable or generation failed."), 503: error("Pearl is not ready."),
  }, "no-store"), {
    request: { body: body(z.object({
      text: nonblank.describe("At most 280 JavaScript string characters after trimming."),
      lang: str.nullish().describe("Optional language hint, such as a BCP 47 tag. Uses the primary subtag."),
    })) },
    description: "Requires a non-anonymous viewer and checks billing when durable storage is configured. Limited to 30 requests per minute per viewer.",
  });
}
