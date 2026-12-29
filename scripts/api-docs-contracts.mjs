import "./api-docs/schema.mjs";
import { OpenAPIRegistry, OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { MAX_CHAT_MESSAGE_CHARS } from "../lib/chat/limits.ts";
import { codeFilesQuery, codeFilesWrite } from "../lib/coder/project-code-files.ts";
import { projectCodePatch } from "../lib/coder/project-code-model.ts";
import { chatWriteGuard, chatSessionInput } from "../lib/db/chat-write.ts";
import { prepareChatInput } from "../lib/db/prepare-chat.ts";
import { WORK_MODES } from "../lib/work-mode.ts";
import { registerContracts as registerAgents } from "./api-docs/agents.mjs";
import { registerContracts as registerBody } from "./api-docs/body.mjs";
import { registerContracts as registerChat } from "./api-docs/chat.mjs";
import { registerContracts as registerContent } from "./api-docs/content.mjs";
import { registerContracts as registerFinance } from "./api-docs/finance.mjs";
import { registerContracts as registerIdentity } from "./api-docs/identity.mjs";
import { registerContracts as registerIntegrations } from "./api-docs/integrations.mjs";
import { registerContracts as registerMacBridge } from "./api-docs/mac-bridge.mjs";
import { registerContracts as registerPersonal } from "./api-docs/personal.mjs";
import { registerContracts as registerPlatform } from "./api-docs/platform.mjs";
import { registerContracts as registerProjects } from "./api-docs/projects.mjs";
import { registerContracts as registerTax } from "./api-docs/tax.mjs";
import { registerContracts as registerV1 } from "./api-docs/v1.mjs";

const registry = new OpenAPIRegistry();
const workMode = z.enum(WORK_MODES.map(({ key }) => key));
const specialist = z.enum(WORK_MODES.map(({ key }) => key).filter(key => key !== "auto"));
const json = schema => ({ "application/json": { schema } });
const response = (description, schema) => ({ description, content: json(schema) });
const error = description => response(description, z.object({ error: z.string() }));
const body = schema => ({ required: true, content: json(schema) });
const signedIn = [{ pearlSessionCookie: [] }, { pearlBearer: [] }];
const ok = z.object({ ok: z.literal(true), title: z.string().optional() });
const idParams = z.object({ id: z.string().min(1) });
const textError = description => ({
  description, content: { "text/plain": { schema: { type: "string" } } },
});
const redirect = description => ({
  description, headers: { Location: { schema: { type: "string" } } },
});

registry.registerPath({
  method: "get",
  path: "/api/health",
  summary: "Check application database readiness",
  description: "An unconfigured database is allowed only in local development. The result is not cacheable.",
  security: [],
  responses: Object.fromEntries([[200, "Ready"], [503, "Not ready"]].map(([status, title]) => [
    status,
    {
      ...response(title, z.object({
        ok: z.literal(status === 200),
        database: status === 200 ? z.enum(["ready", "unconfigured"]) : z.enum(["unavailable", "unconfigured"]),
      })),
      headers: { "Cache-Control": { schema: { type: "string", const: "no-store" } } },
    },
  ])),
});

registry.registerPath({
  method: "post",
  path: "/api/chats/prepare",
  summary: "Prepare a chat for an eve send",
  description: "Creates or updates a chat without calling the model. Reuse the same request ID and payload when retrying after a lost response. Opt-in `sessionBinding: \"server\"` prewarms or reuses a saved eve session and returns `chat.session`. For an existing chat, supply `expectedSessionId` and `expectedNextIndex`; `replaceSession: true` requests a new session. Preparation is not a delivery receipt. Rate limiting is reported inside HTTP 200. To bind a Project Code workspace, supply a project, `workMode: \"coder\"`, and distinct selected roots, and use `kind: \"chat\"`.",
  security: signedIn,
  request: { body: body(prepareChatInput.safeExtend({
    builtinSpecialistKey: specialist.nullish(),
    workMode: workMode.optional(),
    message: z.string().max(MAX_CHAT_MESSAGE_CHARS).optional()
      .openapi({ description: "Limit applies to Unicode code points after trimming." }),
  })) },
  responses: {
    200: response("Prepared chat or rate-limit decision", z.union([
      z.object({
        allowed: z.literal(true),
        chat: z.object({
          id: z.string(), title: z.string(), projectId: z.string().nullable(), workMode,
          session: chatSessionInput.optional(),
          macGrantId: z.uuid().optional(),
        }),
      }),
      z.object({ allowed: z.literal(false), message: z.string(), retryAfter: z.number().describe("Seconds") }),
    ])),
    400: error("Invalid message or chat"),
    401: error("No authenticated viewer"),
    402: error("Cloud sandbox plan required"),
    403: error("GitHub repository access is unavailable"),
    404: error("Project not found"),
    409: error("The chat, writer or retry receipt no longer matches"),
    503: response("Database, server binding, or eve prewarm unavailable", z.object({
      error: z.string(), code: z.enum(["chat_binding_disabled", "eve_bootstrap_unavailable"]).optional(),
    })),
  },
});

const baseCodeRoot = z.object({ id: z.uuid(), alias: z.string() });
const repoCodeRoot = baseCodeRoot.extend({
  kind: z.literal("repo"),
  repo: z.string(),
  defaultRef: z.string().optional(),
});
const folderCodeRoot = baseCodeRoot.extend({ kind: z.literal("folder") });
const projectCodeEnvelope = z.object({
  settings: z.object({
    defaultEnvironment: z.enum(["cloud", "local"]),
    cloudVcpus: z.number().int().optional(),
    cloudTimeoutMinutes: z.number().int().optional(),
  }),
  roots: z.array(z.discriminatedUnion("kind", [
    repoCodeRoot.extend({ bindingGeneration: z.string() }), folderCodeRoot,
  ])),
  sessions: z.array(z.object({
    id: z.string(), title: z.string(), updatedAt: z.iso.datetime(),
    roots: z.array(z.discriminatedUnion("kind", [
      repoCodeRoot.extend({ ref: z.string() }), folderCodeRoot,
    ])),
  })),
});

for (const method of ["get", "patch"]) {
  const patch = method === "patch";
  registry.registerPath({
    method,
    path: "/api/projects/{id}/code",
    summary: patch ? "Update Project Code settings or roots" : "List Project Code settings, roots, and sessions",
    security: signedIn,
    request: { params: idParams, ...(patch && { body: body(projectCodePatch) }) },
    responses: {
      200: response("Project Code workspace", projectCodeEnvelope),
      401: error("Sign-in required"),
      404: error("Project or root not found"),
      503: error("Database or GitHub unavailable"),
      ...(patch && {
        400: error("Invalid settings, root or branch"),
        403: error("GitHub repository access is unavailable"),
        409: error("Settings conflict, duplicate folder alias, or folder limit"),
      }),
    },
  });
}

const codeVersion = codeFilesWrite.shape.version;
for (const method of ["get", "patch"]) {
  const patch = method === "patch";
  registry.registerPath({
    method,
    path: "/api/chats/{id}/code-files",
    summary: patch ? "Save a versioned Project Code file" : "List, read, or diff Project Code files",
    description: patch
      ? "Save an existing UTF-8 file using the version returned when it was read. Reload after a conflict."
      : "Paths are relative to the selected root. Omit the path to list the root directory; supply a file path for read or diff.",
    security: signedIn,
    request: {
      params: idParams,
      ...(patch ? { body: body(codeFilesWrite) } : {
        query: codeFilesQuery.safeExtend({
          action: codeFilesQuery.shape.action.default("list"),
          path: codeFilesQuery.shape.path.default(""),
        }),
      }),
    },
    responses: {
      200: response("Workspace file result", patch ? z.object({ version: codeVersion }) : z.union([
        z.object({ entries: z.array(z.object({ name: z.string(), isDirectory: z.boolean() })) }),
        z.object({ text: z.string(), version: codeVersion.optional() }),
      ])),
      400: error("Invalid input or unsupported file"),
      401: error("Sign-in required"),
      402: error("Cloud sandbox plan required"),
      403: error("Workspace grant or GitHub access unavailable"),
      404: error("Session, selected root or file not found"),
      409: error("File or workspace changed"),
      410: error("Sandbox expired or its snapshot is unavailable"),
      413: error("File or directory output is too large or not text"),
      503: error("Workspace temporarily unavailable"),
    },
  });
}

const desktopScheme = z.enum(["pearl", "pearl-dev"]);
const handoffValue = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
registry.registerPath({
  method: "get",
  path: "/api/auth/desktop-start",
  summary: "Start desktop browser sign-in",
  security: [],
  request: {
    query: z.object({ provider: z.enum(["google", "apple"]), scheme: desktopScheme, challenge: handoffValue }),
  },
  responses: {
    303: redirect("Open the provider or return to the desktop app with a sign-in error"),
    400: textError("Invalid request or server origin"),
    429: textError("Too many sign-in requests"),
  },
});

registry.registerPath({
  method: "get",
  path: "/api/auth/desktop-callback",
  summary: "Return from browser sign-in to the desktop app",
  description: "Requires the matching browser handoff cookie. A successful handoff also requires an active browser session.",
  security: [],
  request: {
    query: z.object({
      scheme: desktopScheme, challenge: handoffValue, nonce: handoffValue,
      failed: z.string().optional(), error: z.string().optional(),
    }),
  },
  responses: {
    303: redirect("Return an expiring handoff code or a sign-in error to the app"),
    400: textError("Invalid or expired browser handoff"),
  },
});

const desktopError = description => response(description, z.object({ message: z.string() }));
registry.registerPath({
  method: "post",
  path: "/api/auth/desktop-exchange",
  summary: "Exchange a desktop handoff code for a session",
  security: [],
  request: { body: body(z.object({ scheme: desktopScheme, code: handoffValue, verifier: handoffValue })) },
  responses: {
    200: response("Desktop session", z.object({ token: z.string() })),
    400: desktopError("Invalid request"),
    401: desktopError("Invalid, expired, or consumed handoff"),
    429: desktopError("Too many sign-in requests"),
    503: desktopError("Sign-in unavailable"),
  },
});

// eve owns the event vocabulary. Document the envelope Pearl validates,
// without treating additional eve event fields as errors.
const event = z.looseObject({
  type: z.string().min(1),
  meta: z.looseObject({
    position: z.looseObject({ line: z.number().int().nonnegative(), index: z.number().int().min(0).max(2_147_483_647) }).optional(),
    next: z.number().int().nonnegative().optional(),
    endOfLine: z.boolean().optional(),
  }).optional(),
});
const syncInput = chatWriteGuard.extend({
  session: chatSessionInput.nullish(),
  events: z.array(event).optional(),
  append: z.array(z.object({ event, eventIndex: z.number().int().min(0).max(2_147_483_647) })).optional(),
  pendingUserMessage: z.string().max(MAX_CHAT_MESSAGE_CHARS).optional(),
  deniedPendingMessage: z.string().min(1).max(MAX_CHAT_MESSAGE_CHARS).optional(),
  markRead: z.boolean().optional(),
  upgradeTitleFrom: z.string().optional(),
}).openapi({ not: { required: ["events", "append"] } });

registry.registerPath({
  method: "post",
  path: "/api/chats/{id}/sync",
  summary: "Persist a chat transcript or session cursor",
  description: "Use one action per call. Send `append` with the expected session and next index for an incremental write, or `events` for a snapshot; never send both. On a conflict, reload the winning transcript and cursor before further writes. `markRead` returns `lastReadAt`; other successful writes return `ok: true` and sometimes an updated title.",
  security: signedIn,
  request: { params: z.object({ id: z.string().min(1) }), body: body(syncInput) },
  responses: {
    200: response("Synchronized or marked read", z.union([ok, z.object({ lastReadAt: z.iso.datetime() })])),
    400: error("Invalid request or cursor, or no action supplied"),
    401: error("Sign-in required"),
    409: response("Chat write conflict; reload before writing", z.object({ ok: z.literal(false), conflict: z.literal(true) })),
  },
});

registry.registerPath({
  method: "get",
  path: "/api/chats/stream",
  summary: "Watch changes to the chat list",
  description: "A server-sent event feed for chat-list updates, not assistant text. `chats` frames contain a JSON list payload and `emittedAt`; keep-alives are SSE comments.",
  security: signedIn,
  responses: {
    200: {
      description: "Server-sent event stream",
      content: { "text/event-stream": { schema: { type: "string" } } },
    },
    401: error("No authenticated viewer"),
    503: error("Database-backed chat is unavailable"),
  },
});

for (const register of [
  registerAgents, registerBody, registerChat, registerContent, registerFinance,
  registerIdentity, registerIntegrations, registerPersonal, registerPlatform,
  registerProjects, registerTax, registerV1, registerMacBridge,
]) register(registry);

export function generatePearlContracts() {
  const keys = new Set();
  for (const definition of registry.definitions) {
    if (definition.type !== "route") continue;
    const { method, path } = definition.route;
    const key = `${method.toUpperCase()} ${path}`;
    if (keys.has(key)) throw new Error(`Duplicate API contract: ${key}`);
    keys.add(key);
  }
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: "3.1.1",
    info: { title: "Pearl", version: "1" },
  });
}
