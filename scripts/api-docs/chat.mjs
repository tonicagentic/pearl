import { z } from "zod";
import { TRIGGER_KINDS } from "../../lib/automations/types.ts";
import { HISTORY_PAGE_SIZE } from "../../lib/chat/offline-history.ts";
import { QUICK_JOB_SPECIALISTS } from "../../lib/chat/job-handoff.ts";
import { MAX_CHAT_MESSAGE_CHARS } from "../../lib/chat/limits.ts";
import {
  AGENT_MARK_BROWS, AGENT_MARK_GAZES, AGENT_MARK_SHAPES, AGENT_MARK_TALKS,
} from "../../lib/custom-agents/mark.ts";
import { QUICK_PATH_MODEL_HISTORY_TURNS } from "../../lib/pearl-lane.ts";
import { WORK_MODES } from "../../lib/work-mode.ts";
import { body, error, id, json, publicAccess, redirect, signedIn, text } from "./schema.mjs";

const str = z.string();
const bool = z.boolean();
const index = z.int().nonnegative();
const date = z.iso.datetime();
const object = z.looseObject({});
const nullableId = str.nullable();
const ok = z.object({ ok: z.literal(true) });
const failed = z.object({ ok: z.literal(false) });
const workMode = z.enum(WORK_MODES.map(({ key }) => key));
const filingKey = z.enum(WORK_MODES.map(({ key }) => key).filter(key => key !== "auto"));
const presence = z.enum(["working", "waiting", "unread", "idle"]);
const listMode = z.enum(["quick", "durable"]);
const billingReason = z.enum([
  "unpaid", "payment_failed", "cap_reached", "trial_cap_reached",
  "guest_limit_reached", "billing_misconfigured",
]);
const role = z.enum(["user", "assistant"]);
const idParams = z.object({ id });
const notFound = error("No chat or resource visible to this viewer");
const unauthorized = error("No authenticated viewer");
const databaseUnavailable = error("Database-backed chat is unavailable");
const appViewerSecurity = [...signedIn, { pearlPasswordSessionCookie: [] }];
const eveSessionSecurity = [...appViewerSecurity, { eveVercelOidc: [] }];
const billingError = json("Billing required", z.object({ error: str, reason: billingReason.nullable() }));
const header = (schema, description) => ({ schema, ...(description && { description }) });
const noStore = header({ type: "string", const: "no-store" });
const cache = (response, cacheControl = noStore) => ({
  ...response, headers: { ...response.headers, "Cache-Control": cacheControl },
});
const retryAfter = response => ({
  ...response,
  headers: { ...response.headers, "Retry-After": header({ type: "integer" }, "Seconds to wait") },
});
const rateLimited = retryAfter(error("Rate limit exceeded"));

const spokenTurn = z.object({ id: str, role, text: str });
const connectionPrompt = z.object({
  provider: z.enum(["gmail", "calendar", "drive", "github", "vercel", "finances",
    "apple_calendar", "apple_reminders", "apple_contacts"]),
  label: str,
  authorizeEndpoint: z.enum([
    "/api/google-accounts/authorize", "/api/mailboxes/authorize", "/api/connections/authorize",
  ]).nullable(),
  connectionId: nullableId, settingsPath: str, settingsLabel: str, resumePrompt: str,
});
const handoffSpecialist = z.enum(QUICK_JOB_SPECIALISTS).nullish();
const jobHandoff = z.object({
  title: str, summary: str, prompt: str, specialist: handoffSpecialist,
  projectId: nullableId.optional(), reason: str.nullish(),
});
const startedSession = z.object({ chatId: str, href: str, title: str, specialist: handoffSpecialist });
const quickTurn = spokenTurn.extend({
  connectionPrompts: z.array(connectionPrompt).optional(),
  jobHandoff: jobHandoff.optional(),
  startedSession: startedSession.optional(),
});
const chatHead = z.object({
  id: str, title: str, updatedAt: date, projectId: nullableId,
  waitingForInput: bool, presence, mode: z.literal("quick"), workMode,
});
const chatList = z.object({
  chats: z.array(chatHead.extend({
    lastReadAt: date.nullable(), remoteAgentId: nullableId, builtinSpecialistKey: nullableId,
    lastMessagePreview: str.nullable(), isAutomation: bool,
  })),
  nextCursor: str.nullable(),
});
const event = z.looseObject({
  type: id,
  meta: z.looseObject({
    position: z.object({ line: index, index }).optional(),
    next: index.optional(), endOfLine: bool.optional(),
  }).optional(),
});
const sessionCursor = z.looseObject({ sessionId: id, streamIndex: index, inbox: str.optional() });
const activeChat = z.object({
  id: str, title: str, kind: z.enum(["chat", "job"]), eveOnly: bool, workMode,
  lastReadAt: date.nullable(), pendingUserMessage: str.nullable(), projectId: nullableId,
  remoteAgentId: nullableId, builtinSpecialistKey: nullableId,
  customAgent: z.object({
    id: str, name: str, accent: str, instructions: str,
    markShape: z.enum(AGENT_MARK_SHAPES), markTalk: z.enum(AGENT_MARK_TALKS),
    markBrows: z.enum(AGENT_MARK_BROWS), markGaze: z.enum(AGENT_MARK_GAZES),
  }).nullable(),
  events: z.array(event), eventIndices: z.array(index.nullable()),
  transcript: z.array(spokenTurn), archive: z.array(spokenTurn),
  replayIds: z.record(str, str), replayThrough: z.int().optional(),
  session: sessionCursor.optional(), spokenTurns: z.array(spokenTurn), quickTurns: z.array(quickTurn),
  nextEventIndex: index, hydratedFromIndex: index, hasOlder: bool,
  archiveBefore: z.int().positive().nullable().optional(),
});
const eventHistory = z.object({
  events: z.array(event), turns: z.array(spokenTurn), nextBeforeIndex: index.nullable(), hasOlder: bool,
});
const archivedEntry = z.object({
  sequence: z.int().positive(), id: str, occurredAt: date, sessionId: nullableId,
  line: index.nullable(), slot: index.nullable(), legacyIndex: index.nullable(), turnId: nullableId,
  fact: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("message"), role: z.enum(["user", "assistant"]), text: str,
      references: z.array(z.object({ name: str, mediaType: str.optional(), attachmentId: str.optional() })),
    }),
    z.object({ kind: z.literal("tool"), callId: str, label: str }),
    z.object({ kind: z.literal("approval"), interactionId: str }),
  ]),
  outcome: str.optional(),
});
const destinations = {
  projectId: nullableId.optional(), businessEntityId: nullableId.optional(), goalId: nullableId.optional(),
};
const trimmedMessage = str.max(MAX_CHAT_MESSAGE_CHARS)
  .describe("Limit is counted in Unicode code points after trimming.");
const offlineId = str.min(1).max(128);
const offlineIds = z.array(offlineId).min(1).max(HISTORY_PAGE_SIZE);
const offlineCursor = z.object({
  id: offlineId, source: z.int().min(0).max(3), position: index,
});
const historyInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("list"), cursor: offlineId.nullable(), ids: offlineIds.optional() }),
  z.object({ kind: z.literal("text"), cursor: offlineCursor.nullable(), ids: offlineIds }),
]);
const historyResult = z.union([
  z.object({
    chats: z.array(z.object({
      id: str, title: str, updatedAt: date, projectId: nullableId, builtinSpecialistKey: nullableId,
      customAgentId: nullableId, workMode, mode: listMode, revision: str,
    })),
    nextCursor: str.nullable(),
  }),
  z.object({ chunks: z.array(z.object({ id: str, turns: z.array(spokenTurn) })), nextCursor: offlineCursor.nullable() }),
]);
const file = z.object({
  id: str, path: str, byteLength: index, version: z.int().positive(), createdAt: date, updatedAt: date,
});
const files = z.object({ files: z.array(file) });
const emptyChatList = z.object({ chats: z.tuple([]), nextCursor: z.null() });
const emptySearch = z.object({ chats: z.tuple([]) });
const emptyFiles = z.object({ files: z.tuple([]) });
const chatAbsent = z.object({ chat: z.null() });
const view = z.object({ viewUrl: str });
const controlMode = z.enum(["agent", "user"]);
const tab = z.object({ id: str, url: str, title: str, active: bool });
const browserInput = z.discriminatedUnion("op", [
  z.object({ op: z.literal("control"), mode: controlMode }),
  z.object({ op: z.enum(["select", "close"]), tabId: str }),
  z.object({ op: z.literal("new"), url: str.optional() }),
  z.object({ op: z.literal("navigate"), url: str, tabId: str.optional() }),
  z.object({ op: z.enum(["back", "forward", "reload"]), tabId: str.optional() }),
  z.object({ op: z.literal("heartbeat") }),
]);
const browserResult = z.object({
  ok: bool, controlMode, tabs: z.array(tab), url: str.nullable(), title: str.nullable(), note: str.optional(),
});
const viewerFailures = {
  401: unauthorized, 402: billingError, 403: error("Anonymous viewers cannot use collaboration"),
  404: notFound, 429: rateLimited, 502: error("Viewer service or sandbox unavailable"), 503: databaseUnavailable,
};

function registerChat(add) {
  add("get", "/api/chats", "List chat history", {
    description: "Pass the opaque `nextCursor` back as `cursor`. A missing or unrecognized cursor starts at the newest page. The legacy `mode` values are accepted but do not filter results. A specialist filter selects that specialist's history; otherwise the list excludes specialist and custom-agent threads. Returns an empty list if durable storage is not ready.",
    request: { query: z.object({
      cursor: str.optional(), builtinSpecialistKey: filingKey.optional(), mode: listMode.optional(),
    }) },
    responses: { 200: json("Chat page", chatList), 400: error("Invalid mode or specialist"),
      401: json("No authenticated viewer", emptyChatList) },
  });
  add("post", "/api/chats", "Create a saved chat", {
    description: "Creates a durable row without sending a model message. The optional pending text is trimmed and saved for the client to send. Omitting the body creates an empty chat. For the current prepare-and-send flow use `/api/chats/prepare`.",
    request: { body: body(z.object({
      pendingUserMessage: trimmedMessage.optional(), ...destinations,
      builtinSpecialistKey: filingKey.nullish(), workMode: workMode.optional(),
    }), false) },
    responses: {
      200: json("Created chat", z.object({ chat: chatHead.extend({
        presence: z.literal("idle"), waitingForInput: z.literal(false), goalId: nullableId,
        remoteAgentId: nullableId, builtinSpecialistKey: nullableId,
      }) })),
      400: error("Invalid destination, specialist or work mode"), 401: unauthorized,
      429: json("Create rate limit exceeded", z.object({ error: str, retryAfter: index })),
      500: { description: "Unhandled failure, including a pending message exceeding the checked limit" },
      503: databaseUnavailable,
    },
  });
  add("get", "/api/chats/{id}", "Read a chat or page older turns", {
    description: "The default hydrates the recent turn-aligned window; omitted `session` means there is no session cursor. For legacy scrollback, start with `hydratedFromIndex` and page using `beforeIndex`/`nextBeforeIndex`. With archive reads enabled, `history=archive` returns saved messages and display-only summaries, and `archiveBefore` takes the archive cursor. Neither history cursor is an eve stream position.",
    request: { params: idParams, query: z.object({
      beforeIndex: index.optional(), history: z.literal("archive").optional(), archiveBefore: z.int().positive().optional(),
    }) },
    responses: {
      200: json("Hydrated chat or older history page", z.union([
        z.object({ chat: activeChat }), z.object({ history: eventHistory }),
        z.object({ archive: z.object({ entries: z.array(archivedEntry), nextBefore: z.int().positive().nullable() }) }),
      ])),
      400: error("Invalid history cursor"), 401: json("No authenticated viewer", chatAbsent),
      404: json("Chat or archive not found", z.union([
        chatAbsent, z.object({ history: z.null() }), z.object({ archive: z.null() }), z.object({ error: str }),
      ])),
      503: json("Database-backed chat is unavailable", chatAbsent),
    },
  });
  add("patch", "/api/chats/{id}", "Update chat metadata", {
    description: "Supply at least one field. Null detaches a destination or connected agent. Work mode does not change the specialist filing key. Changes are applied in sequence, so a failed multi-field update can leave earlier fields changed; reload before retrying.",
    request: { params: idParams, body: body(z.object({
      ...destinations, remoteAgentId: nullableId.optional(), title: id.optional(), workMode: workMode.optional(),
    }).openapi({ minProperties: 1 })) },
    responses: {
      200: json("Updated fields", ok.extend({
        ...destinations, remoteAgentId: nullableId.optional(), title: str.optional(), updatedAt: date.optional(),
        workMode: workMode.optional(),
      })),
      400: error("Missing/invalid changes or destination cannot be attached"), 401: unauthorized,
      404: notFound, 503: databaseUnavailable,
    },
  });
  add("delete", "/api/chats/{id}", "Delete an owned chat", {
    description: "Deletes the caller's saved chat. An already deleted or inaccessible chat returns 404.",
    request: { params: idParams },
    responses: {
      200: json("Deleted", ok), 401: json("No authenticated viewer", failed),
      404: json("Chat not found", failed), 503: json("Database-backed chat unavailable", failed),
    },
  });
  add("get", "/api/chats/search", "Search chat history", {
    description: "Matches the caller's visible chat titles and user-visible transcript text. A title match need not include a snippet.",
    request: { query: z.object({ q: id }) },
    responses: {
      200: json("Matching chats", z.object({ chats: z.array(chatHead.extend({
        lastReadAt: date.nullable(), snippet: str.nullable(),
      })) })),
      400: error("A nonblank query is required"), 401: json("No authenticated viewer", emptySearch),
      503: json("Database-backed chat is unavailable", emptySearch),
    },
  });
  add("post", "/api/chats/history", "Page display-only offline chat history", {
    description: "`list` returns a manifest with opaque revisions and a cursor ordered by immutable chat ID; it can be narrowed to the supplied IDs. `text` reads transcript chunks for the supplied chat IDs, in cursor order; a chunk can be empty or share a chat ID with another chunk. Start with `cursor: null` and reuse `nextCursor` for the same kind and IDs. Display text is not an eve session snapshot or valid resume/send state.",
    request: { body: body(historyInput) },
    responses: {
      200: cache(json("Manifest or display-text page", historyResult), header({ type: "string", const: "private, no-store" })),
      400: error("Invalid kind, page cursor or ID list"), 401: unauthorized, 503: databaseUnavailable,
    },
  });
  add("post", "/api/chats/send-limit", "Check and consume a chat send allowance", {
    description: "Consumes from the authenticated viewer's send limit and does not send a message. Rate-limit denial is an HTTP 200 decision; `retryAfter` is seconds. Without durable storage this compatibility endpoint returns `allowed: true`.",
    request: { body: body(z.object({ message: trimmedMessage.optional() }), false) },
    responses: {
      200: json("Allowance decision", z.union([
        z.object({ allowed: z.literal(true) }),
        z.object({ allowed: z.literal(false), message: str, retryAfter: index }),
      ])),
      401: unauthorized, 500: { description: "Unhandled failure, including a message exceeding the checked limit" },
    },
  });
  add("put", "/api/chats/{id}/spoken-turns", "Save a voice-call transcript", {
    description: "Blank or invalid drafts are dropped; at least one nonblank line is required. `pearl` is returned as `assistant`. Identical normalized recordings are deduplicated and the response contains the stored lines and IDs, not just the submitted batch.",
    request: { params: idParams, body: body(z.object({
      turns: z.array(z.object({ role: z.enum(["user", "pearl"]), text: str })).min(1),
    })) },
    responses: {
      200: json("Stored spoken turns", z.object({ spokenTurns: z.array(spokenTurn) })),
      400: error("No usable spoken lines"), 401: unauthorized, 404: notFound, 503: databaseUnavailable,
    },
  });
  for (const method of ["get", "post"]) {
    const write = method === "post";
    add(method, "/api/chats/{id}/diagnostics", write ? "Set chat diagnostics exclusion" : "Read chat diagnostics exclusion", {
      tags: ["Chat diagnostics · internal"],
      description: "Reads or changes the viewer's diagnostics exclusion for an owned chat; it does not delete the transcript.",
      request: { params: idParams, ...(write && { body: body(z.object({ excluded: bool })) }) },
      responses: {
        200: json("Chat diagnostics preference", z.object({ chatId: str, excluded: bool })),
        401: error("Sign-in with durable storage required"), 404: notFound,
        ...(write && { 400: error("Expected a boolean excluded field") }),
      },
    });
  }
  add("get", "/api/chats/{id}/files", "List or read saved chat files", {
    description: "Without a selector, returns file metadata. `fileId` takes precedence over `path` and normally returns the stored text (which may be a signed Blob URL), not a JSON wrapper. A path lookup serves the path's media type or redirects a trusted Blob URL. `download=1` sets attachment disposition and enables the Blob redirect for ID reads. File bodies are private and non-cacheable; active content is sandboxed by response headers.",
    request: { params: idParams, query: z.object({
      fileId: str.optional(), path: str.optional(), download: z.literal("1").optional(),
    }) },
    responses: {
      200: {
        description: "File list or path-dependent file body",
        headers: {
          "Content-Disposition": header({ type: "string" }, "Present for direct file reads"),
          "X-Content-Type-Options": header({ type: "string", const: "nosniff" }),
          "Content-Security-Policy": header({ type: "string" }, "Present for active file types"),
          "Cache-Control": header({ type: "string", const: "private, no-store" }, "Present for direct file reads"),
        },
        content: {
          "application/json": { schema: {
            description: "File list without a selector; raw stored content for a selected .scene.json file.",
            anyOf: [z.toJSONSchema(files, { target: "openapi-3.0" }), {}],
          } },
          ...Object.fromEntries(["text/plain", "text/markdown", "text/html", "image/svg+xml",
            "application/pdf", "image/png", "image/jpeg", "image/webp"].map(type => [
            type, { schema: { type: "string" } },
          ])),
        },
      },
      302: redirect("Follow the signed Blob URL"),
      401: json("No authenticated viewer", emptyFiles), 404: notFound,
      503: json("Database-backed files unavailable", emptyFiles),
    },
  });
  add("put", "/api/chats/{id}/files", "Save an edit in the durable file mirror", {
    description: "Writes the owned chat's saved copy, not the live eve sandbox. Content is UTF-8 text up to 2 MiB. Blob persistence is best effort; the database copy is still updated when Blob persistence fails.",
    request: { params: idParams, body: body(z.object({
      path: id.describe("Trimmed; cannot contain NUL or `..`"), content: str,
    })) },
    responses: {
      200: json("Saved path and UTF-8 length", ok.extend({ path: str, byteLength: index })),
      400: error("Invalid JSON, path or content"), 401: unauthorized, 404: notFound,
      413: error("Content exceeds 2 MiB"), 503: databaseUnavailable,
    },
  });
  add("get", "/api/chats/{id}/computer", "Read the Computer panel snapshot", {
    tags: ["Chat collaboration · internal"],
    description: "Reads existing state only; it does not start a sandbox or return control secrets.",
    request: { params: idParams },
    responses: {
      200: json("Panel state", z.object({
        session: sessionCursor.nullable(), waitingForInput: bool, files: z.array(file),
        browser: z.object({ active: bool }), desktop: z.object({ active: bool }),
        previews: z.array(z.object({
          kind: z.enum(["dev-server", "expo-simulator"]), url: str, label: str, repoFullName: str.nullable(),
        })),
      })),
      401: unauthorized, 404: notFound, 503: databaseUnavailable,
    },
  });
  for (const surface of ["browser", "desktop"]) {
    add("get", `/api/chats/{id}/${surface}`, `Open the chat's ${surface} viewer`, {
      tags: ["Chat collaboration · internal"],
      description: "For the interactive Pearl UI. May start or resume its chat-scoped sandbox. Returns a viewer URL but no control secret.",
      request: { params: idParams },
      responses: { 200: json("Viewer address", view), ...viewerFailures },
    });
  }
  add("post", "/api/chats/{id}/browser", "Apply an interactive browser UI action", {
    tags: ["Chat collaboration · internal"],
    description: "For the signed-in chat owner's browser panel. Supports handing control between user and agent, tab and address-bar actions, and the panel heartbeat. Returns current tab state but never the control secret or page snapshots.",
    request: { params: idParams, body: body(browserInput) },
    responses: { 200: json("UI action result; inspect ok for action outcome", browserResult),
      400: error("Invalid JSON or unsupported operation/arguments"), ...viewerFailures },
  });
}

// OpenAPI describes the HTTP entity as a string, not an array of parsed events.
// The extension describes one decoded record and does not change the wire format.
function ndjson(description, line) {
  const { $schema: _dialect, ...record } = z.toJSONSchema(line, { io: "input" });
  return {
    description,
    content: { "application/x-ndjson": { schema: { type: "string" }, "x-pearl-ndjson-line-schema": record } },
  };
}

const quickUsage = z.object({
  inputTokens: z.number().nullable(), outputTokens: z.number().nullable(),
  cacheReadTokens: z.number().nullable(), cacheWriteTokens: z.number().nullable(),
  reportedCostUsd: z.number().nullable(), costUsd: z.number().nullable(),
});
const quickLine = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text-delta"), delta: str }),
  z.object({ type: z.enum(["tool-start", "tool-end"]), toolName: str, label: str }),
  z.object({ type: z.literal("connection-required"), prompt: connectionPrompt }),
  z.object({ type: z.literal("job-handoff"), handoff: jobHandoff }),
  z.object({ type: z.literal("session-started"), session: startedSession }),
  z.object({ type: z.literal("escalate") }),
  z.object({ type: z.literal("error"), message: str }),
  z.object({ type: z.literal("done"), turns: z.array(quickTurn), chatId: str,
    title: str.optional(), usage: quickUsage.optional() }),
]);
const quickOptions = { historyTurns: z.number().optional(), model: str.nullish() };
const quickInput = z.union([
  z.object({ chatId: str.nullish(), message: id, ...quickOptions }),
  z.object({
    chatId: z.null().optional(), temporary: z.object({
      message: trimmedMessage.min(1),
      history: z.array(z.object({ role, content: str.max(MAX_CHAT_MESSAGE_CHARS * 2) })).max(QUICK_PATH_MODEL_HISTORY_TURNS),
    }), ...quickOptions,
  }),
]);

function registerComposer(add) {
  add("post", "/api/chat/quick", "Send a legacy quick-chat turn", {
    tags: ["Chat · legacy clients"],
    description: "Compatibility writer for older clients. Send either a saved-chat message (blank or omitted chat ID creates a chat) or `temporary` text and history without a top-level message or saved chat ID. Temporary sends do not persist a chat. The history window is floored and clamped from 4 to 40. Updated clients use the prepare/eve flow.",
    request: { body: body(quickInput) },
    responses: {
      200: cache(ndjson("One UTF-8 JSON event per newline. Append text deltas; `done` carries the resulting turns (empty chatId for temporary chat), `error` reports an in-stream failure, and `escalate` closes without `done`. Disconnects or aborts can close without a terminal record. No cursor, reconnect, or replay contract; do not blindly repeat a paid send.", quickLine)),
      400: error("Missing message or invalid temporary send"), 401: unauthorized, 402: billingError,
      404: notFound, 409: json("Turn is not eligible for the quick path", z.object({ error: str, escalate: z.literal(true) })),
      426: error("Legacy writer disabled; update the app"), 429: rateLimited, 503: databaseUnavailable,
    },
  });
  add("get", "/api/chat/suggested-prompts", "Read suggested composer prompts", {
    security: appViewerSecurity,
    description: "Personalized from the viewer's context. Empty results also cover missing context or generation failure. The app can supply a viewer without credentials in its local development mode.",
    responses: {
      200: json("Suggested prompts", z.object({ prompts: z.array(z.object({ title: str, prompt: str })) })),
      401: error("Sign-in and app readiness required"),
    },
  });
  add("post", "/api/live/token", "Mint a Live voice client token", {
    tags: ["Live voice · native app"],
    security: appViewerSecurity,
    description: "No request body. Returns a short-lived AI Gateway client secret and WebSocket URL for the mobile Live voice session (300-second requested lifetime). Requires a non-anonymous viewer and, in database mode, billing access. The app can supply a viewer without credentials in its local development mode. Treat the response as a credential.",
    responses: Object.fromEntries(Object.entries({
      200: json("Live connection credentials", z.object({ token: str, url: str, expiresAt: z.number().optional() })),
      401: unauthorized, 402: billingError, 403: error("Anonymous viewers cannot use Live voice"),
      429: rateLimited, 502: error("Gateway could not mint a Live client secret"), 503: error("App not ready"),
    }).map(([status, response]) => [status, cache(response)])),
  });
}

const triggerConfig = z.object({
  hour: z.number().optional(), minute: z.number().optional(),
  startHour: z.number().optional(), endHour: z.number().optional(),
  weekday: z.number().optional(), dayOfMonth: z.number().optional(), month: z.number().optional(),
  runAt: str.optional().describe("Local YYYY-MM-DDTHH:mm for a one-time run"),
});
const automationWrite = z.object({
  name: str.min(1).max(120), instructions: str.min(1).max(20_000),
  triggerKind: z.enum(TRIGGER_KINDS), triggerConfig: triggerConfig.optional(),
  timezone: str.max(64).optional().describe("IANA timezone; creation defaults to America/Los_Angeles"),
  notifyPush: bool.optional(), notifyEmail: bool.optional(), enabled: bool.optional(),
});
const automation = z.object({
  id: str, name: str, instructions: str, triggerKind: z.enum(TRIGGER_KINDS), triggerConfig,
  timezone: str, notifyPush: bool, notifyEmail: bool, enabled: bool,
  eveScheduleName: str, lastChatId: nullableId, lastQuietCheckAt: date.nullable(),
  scheduleSummary: str, createdAt: date, updatedAt: date,
});
const automationResponse = json("Saved automation", z.object({ automation }));
const automationFailures = { 401: unauthorized, 503: error("Local/Next automations proxy cannot reach eve") };
const automationWriteFailures = {
  ...automationFailures, 400: error("Invalid input or scheduler rejected the operation"),
  404: error("No automation owned by this viewer has that ID"),
};
const scheduleDescription =
  "Schedule configuration uses local time in the selected timezone. Time parts are normalized for the trigger; weekdays are 0–6 (Sunday first), monthly and annual days are clamped to 1–28, and an hourly window may wrap midnight.";

function registerAutomations(add) {
  const ui = { tags: ["Automations · Pearl app"], security: appViewerSecurity };
  const auth = "Requires a Better Auth session cookie or bearer token, or the deployment's password-session cookie in password mode; runtime/service identities cannot use these UI routes.";
  add("get", "/api/automations", "List the viewer's automations", {
    ...ui,
    description: `${auth} Newest updated first. The last visible run can link to its chat; a quiet check is reported separately rather than exposing a hidden chat.`,
    responses: { 200: json("Owned automations", z.object({ automations: z.array(automation) })), ...automationFailures },
  });
  add("post", "/api/automations", "Create a scheduled automation", {
    ...ui,
    description: `${auth} ${scheduleDescription} Push, email, and enabled default to true. An optional caller-scoped mutation ID returns the existing automation on retry; if the request was claimed but no saved automation is visible, check Jobs before initiating another create. HTTP 200 means the schedule and its app record were saved, not that a run finished. An eligible scheduled run starts a fresh chat; reply notifications honor the saved preferences and a quiet run remains hidden. A one-time schedule is disabled after firing.`,
    request: { body: body(automationWrite.extend({ mutationId: str.regex(/^[\w:-]{1,128}$/).optional() })) },
    responses: {
      200: automationResponse, ...automationFailures, 400: automationWriteFailures[400],
      409: error("Mutation already claimed; check Jobs before creating again"),
    },
  });
  add("patch", "/api/automations/{id}", "Update or toggle an owned automation", {
    ...ui,
    description: `${auth} Fields not supplied retain their existing values. A boolean \`enabled\` without \`name\`, \`instructions\` or \`triggerKind\` selects the toggle-only path; that path ignores other submitted fields. To apply configuration fields along with a toggle, include one of those three fields. The scheduler and app record are updated in sequence; reload after a failure. ${scheduleDescription}`,
    request: { params: idParams, body: body(automationWrite.partial(), false) },
    responses: { 200: automationResponse, ...automationWriteFailures },
  });
  add("delete", "/api/automations/{id}", "Delete an owned automation", {
    ...ui,
    description: `${auth} Removes the schedule and Pearl's saved automation record, not its prior chats. A repeat can return 404.`,
    request: { params: idParams },
    responses: { 200: json("Deleted", ok), ...automationWriteFailures },
  });
}

const eveErrorBody = z.object({
  ok: z.literal(false), error: str, code: str.optional(), errorId: str.optional(),
  eveVersion: str.optional(), protocolVersion: z.number().optional(),
});
const eveError = description => json(description, eveErrorBody);
const eveUnauthorized = {
  ...json("Route authentication rejected the request", eveErrorBody.required({ code: true })),
  headers: { "Cache-Control": noStore, "WWW-Authenticate": header({ type: "string" }) },
};
const unavailableSession = eveError("Session not ready, no longer active, or stranded on another eve version");
const eveAuthDescription =
  "Uses Pearl session auth, the optional deployment password-session cookie, configured Vercel OIDC, or permitted local development auth. These framework routes are ID-addressed; route authentication is not a per-chat ownership check. For first-party clients, use the session associated with the caller's chat.";
const eveMessage = z.union([
  id, z.array(z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: id }),
    z.object({ type: z.literal("file"), mediaType: id, data: str, filename: id.optional() }),
  ])).min(1).max(64),
]);
const eveMessageFields = {
  clientContext: z.union([str, z.array(id), object]).optional(),
  outputSchema: object.optional().describe("Turn-specific JSON Schema for structured output"),
};
const eveCallback = z.strictObject({ callId: id, subagentName: id, token: id, url: z.url() })
  .describe("Framework-issued delegation metadata; not for app clients");
const delegateFields = { callback: eveCallback.optional(), activityObserver: z.unknown().optional() };
const eveCreateFields = {
  message: eveMessage.optional(), operationId: id.optional(), ...eveMessageFields, ...delegateFields,
  protocolVersion: z.number().optional().describe("Remote delegation protocol; consulted only with callback"),
  capabilities: z.strictObject({ requestInput: bool.optional() }).optional(),
};
const eveFollowFields = {
  inbox: str.optional().describe("Opaque value returned by an earlier delivery"),
  idempotencyKey: str.min(1).max(256).optional(),
  turnPolicy: z.enum(["queue", "steer"]).optional(),
  ...eveMessageFields, ...delegateFields,
};
const eveFollowInput = z.union([
  z.strictObject({}),
  z.strictObject({ ...eveFollowFields, message: eveMessage }),
  z.strictObject({
    ...eveFollowFields,
    answers: z.array(z.strictObject({ interactionId: str, optionId: str.optional(), text: str.optional() })).min(1),
  }),
]);
const uploadViolation = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("too-large"), byteLength: index, limit: index, mediaType: str, filename: str.optional() }),
  z.object({ kind: z.literal("disallowed-media-type"), allowedMediaTypes: z.array(str), mediaType: str, filename: str.optional() }),
]);
const uploadError = description => json(description, eveErrorBody.extend({
  violations: z.array(uploadViolation),
}));
const evePostErrors = {
  400: eveError("Invalid request body, message, answers, or control fields"),
  401: eveUnauthorized,
  500: eveError("eve could not process the request"),
};
const eveMessageErrors = {
  ...evePostErrors,
  403: eveError("Forwarded identity is not permitted; tool stubbing also requires an explicit grant on creation"),
  413: uploadError("Inline upload exceeds the size policy"),
  415: uploadError("Inline upload media type is not allowed"),
};
const sessionParams = z.object({ sessionId: id });
const receipt = ok.extend({ sessionId: str, deliveryId: str, inbox: str.optional() });
const eveSessionHeader = header({ type: "string" }, "Addressed eve session ID");
const delivery = (description, schema = receipt) => ({
  ...cache(json(description, schema)),
  headers: { "Cache-Control": noStore, "x-eve-session-id": eveSessionHeader },
});
const uploadDescription =
  "Text or at most 64 text/file parts. Inline attachments are limited to 10 MiB per file by Pearl's eve policy (`image/*`, `text/*`, or `application/pdf`); the host can impose a smaller request limit. File data can be base64, a data URL or a URL; framework-internal attachment references are not accepted.";
const streamStart = {
  startIndex: z.int().optional().describe("Next zero-based stored line; defaults to 0. Negative values count back from the current tail (-1 selects its last line)."),
  includeTailIndex: z.enum(["1", "true"]).optional().describe("Report the opening tail; this also caps the response at that tail when it is available."),
};
const streamQuery = {
  ...streamStart,
  follow: z.enum(["true", "false", "1", "0"]).optional().describe("Default follows live work. Use false or 0 to bound the read at the current tail."),
};
const fact = z.looseObject({ type: str, data: object, scope: object.optional() });
const eveLine = z.union([
  z.object({ at: str, facts: z.array(fact) }), z.object({ progress: fact }),
  z.object({ $eve: z.enum(["heartbeat", "stream.lease-ended", "stream.ended"]) }),
  z.object({ $eve: z.literal("position"), next: index }),
]);
const streamDescription =
  "NDJSON v27: one UTF-8 JSON record per newline, not SSE. A stored line contains an ordered `facts` batch with `at` or a `progress` record; one complete stored line advances the cursor by one, not by the number of facts. Legacy translation can emit a `position` marker with the next cursor. Ignore heartbeats, reconnect from the next unread line after `stream.lease-ended` or an interrupted live connection, and stop after `stream.ended`. Bounded reads may finish at their captured tail without that marker; do not extend the bound on retry. Closing a read does not cancel the turn. Use the same session and cursor on reconnect; deduplicate decoded events by line and fact index.";
const streamResponse = (description, { descendant = false, remote = false } = {}) => ({
  ...ndjson(description, eveLine),
  headers: {
    "Cache-Control": remote ? noStore : header({ type: "string" }, "No-store; direct streams also specify no-transform"),
    "x-eve-session-id": eveSessionHeader,
    "x-eve-stream-format": header({ type: "string", const: "ndjson" }),
    "x-eve-stream-version": header({ type: "string", const: "27" }),
    "x-eve-stream-tail-index": header({ type: "integer", minimum: -1 }, "Last stored line at open, when requested and available; -1 before the first"),
    "x-accel-buffering": header({ type: "string", const: "no" }),
    ...(descendant && { "x-eve-observation-key": header({ type: "string" }, "Opaque reader identity for the resolved child") }),
  },
});
const streamErrors = {
  400: eveError("Invalid stream coordinates or startIndex"), 401: eveUnauthorized,
  404: eveError("Session or requested history was not found"),
  409: eveError("Session unavailable or stranded for this stream request"),
  410: eveError("Retained session history has expired"),
  503: eveError("Stream temporarily unavailable"),
};
const infoSource = z.looseObject({
  logicalPath: str, owner: object, sourceId: str, sourceKind: str,
});
const infoEntries = (entry = infoSource) => z.array(entry);
const namedSource = infoSource.extend({ name: str });
const dynamicSource = infoSource.extend({ slug: str });
const dynamicStatic = entry => z.object({ dynamic: infoEntries(dynamicSource), static: infoEntries(entry) });
const info = z.object({
  kind: z.literal("eve-agent-info"), version: z.literal(5), mode: z.enum(["development", "production"]),
  agent: z.looseObject({
    name: str, nodeId: str, appRoot: str, agentRoot: str, description: str.optional(),
    config: infoSource.extend({ binding: object }), model: object, outputSchema: z.unknown().optional(),
  }),
  capabilities: z.object({ devRoutes: bool }),
  channels: z.object({
    routes: infoEntries(namedSource.extend({ method: str, urlPath: str })), shadowed: z.array(object),
  }),
  composition: z.object({ disabled: z.array(object), shadowed: z.array(object) }),
  connections: infoEntries(infoSource.extend({ connectionName: str, url: str, protocol: str })),
  diagnostics: z.object({ discoveryErrors: index, discoveryWarnings: index }),
  hooks: infoEntries(dynamicSource.extend({ eventNames: z.array(str) })),
  instructions: dynamicStatic(namedSource.extend({ content: str, role: str })),
  instrumentation: infoSource.optional(), kernelEffects: z.array(object),
  memories: infoEntries(infoSource.extend({ slot: str })),
  remoteAgents: z.object({ entries: infoEntries(namedSource), total: index }),
  sandbox: infoSource,
  schedules: infoEntries(namedSource.extend({ cron: str, hasRun: bool })),
  skills: dynamicStatic(namedSource.extend({ description: str, markdown: str })),
  subagents: z.object({ local: infoEntries(namedSource), total: index }),
  tools: dynamicStatic(namedSource.extend({ description: str })),
  workspace: z.object({ resourceRoot: object, rootEntries: z.array(str) }),
});

function registerEveSessions(add) {
  const tags = ["eve · session clients"];
  const operator = ["eve · operators"];
  const health = ok.extend({ status: z.literal("ready"), workflowId: str });
  add("get", "/eve/v1/health", "Check eve channel readiness", {
    tags: operator, security: publicAccess,
    responses: { 200: json("eve channel ready", health) },
  });
  add("head", "/eve/v1/health", "Probe eve channel readiness", {
    tags: operator, security: publicAccess,
    responses: { 200: { description: "eve channel ready; HEAD has no response body" } },
  });
  add("get", "/eve/v1/info", "Inspect the deployed eve agent", {
    tags: operator,
    security: [{ eveVercelOidc: [] }],
    description: "Operator-only manifest (version 5), including server paths and authored instructions. Requires a permitted service/runtime identity or permitted local development access; ordinary Pearl sessions and Vercel OIDC user principals do not grant operator access.",
    responses: {
      200: cache(json("eve agent manifest", info)), 401: eveUnauthorized,
      403: eveError("Authenticated caller is not allowed to inspect agent info"),
      500: evePostErrors[500],
    },
  });
  add("post", "/eve/v1/session", "Accept creation of an eve session", {
    tags, security: eveSessionSecurity,
    description: `${eveAuthDescription} Omit the body or send an empty object to start without a turn. An initial message is required for clientContext, outputSchema, or callback. Reuse an operationId with the same authenticated caller and input when retrying a create; concurrent startup may initially report different IDs, so retrieve the active receipt on retry. A receipt is acceptance, not a model result. ${uploadDescription}`,
    request: { body: body(z.strictObject(eveCreateFields).openapi({
      dependentRequired: { clientContext: ["message"], outputSchema: ["message"], callback: ["message"], activityObserver: ["callback"] },
    }), false) },
    responses: {
      202: delivery("Accepted session; deliveryId identifies a submitted delivery when present", ok.extend({
        sessionId: str, deliveryId: str.optional(),
        status: z.literal("accepted").optional(), protocolVersion: z.number().optional(),
      })),
      ...eveMessageErrors,
      409: eveError("Incompatible remote delegation protocol"),
    },
  });
  add("post", "/eve/v1/session/{sessionId}", "Send eve input or prewarm an existing session", {
    tags, security: eveSessionSecurity,
    description: `${eveAuthDescription} Omit the body or send {} to prewarm without submitting a turn, moving an eligible session to the serving deployment when needed. Otherwise send exactly one of message or answers. Retry an uncertain follow-up with the same idempotencyKey to receive its original delivery receipt; do not reuse that key for new input. Observe its outcome on the session stream. ${uploadDescription}`,
    request: { params: sessionParams, body: body(eveFollowInput, false) },
    responses: {
      200: cache(json("Prewarm completed or unnecessary", ok.extend({
        status: z.enum(["ready", "unsupported", "no_active_session"]),
      }))),
      202: {
        ...cache(json("Input accepted or prewarm queued", z.union([receipt, ok.extend({ status: z.literal("accepted") })]))),
        headers: { "Cache-Control": noStore, "x-eve-session-id": header({ type: "string" }, "Present for an input delivery") },
      },
      ...eveMessageErrors, 409: unavailableSession,
    },
  });
  for (const [action, title, description, schema] of [
    ["cancel", "Cancel an eve turn", "Pass the observed turn ID to avoid stopping a later turn. Omit it or use null for current work. A late cancellation can be a no-op; confirm the target turn's outcome on the stream.", z.strictObject({ turnId: id.nullish() })],
    ["clear", "Clear eve model history", "Cancels running work and clears model history while retaining the same session and saved resources. A stranded session cannot be cleared.", z.strictObject({})],
    ["compact", "Compact eve context", "Queues context summarization after any current turn. A failed or empty compaction leaves existing history intact; see context.settled.", z.strictObject({})],
    ["end", "End an eve session", "Retires the addressed session without creating a replacement. A stranded session may be ended directly.", z.strictObject({ reason: id.optional() })],
    ["reset", "End an eve session via its legacy alias", "Compatibility alias for end; it does not reset or replace the session.", z.strictObject({ reason: id.optional() })],
  ]) {
    add("post", `/eve/v1/session/{sessionId}/${action}`, title, {
      tags, security: eveSessionSecurity, ...(action === "reset" && { deprecated: true }),
      description: `${description} HTTP 202 is a delivery receipt, not confirmation of the eventual outcome.`,
      request: { params: sessionParams, body: body(schema, false) },
      responses: { 202: delivery("Control accepted"), ...evePostErrors, 409: unavailableSession },
    });
  }
  add("get", "/eve/v1/session/{sessionId}/stream", "Read an eve session event stream", {
    tags, security: eveSessionSecurity,
    description: `${eveAuthDescription} ${streamDescription} Use follow=false to read only retained history, including for a stranded session.`,
    request: { params: sessionParams, query: z.object(streamQuery) },
    responses: { 200: streamResponse("eve session records"), ...streamErrors },
  });
  add("get", "/eve/v1/session/{sessionId}/descendants/stream", "Read a verified eve descendant event stream", {
    tags: ["eve · framework internal"],
    security: eveSessionSecurity,
    description: `The JSON-encoded children query is an ordered chain of observed child.opened coordinates (up to eight hops); position is the stored line in the corresponding parent, not a flattened event index. eve verifies each relationship and proxies supported remote children without following redirects. The leaf has its own cursor. ${streamDescription}`,
    request: { params: sessionParams, query: z.object({
      ...streamQuery,
      children: str.max(4096).describe("JSON array of 1–8 objects: sessionId (string) and position (nonnegative stored parent-line index)."),
    }) },
    responses: {
      200: streamResponse("Resolved child records", { descendant: true }), ...streamErrors,
      422: eveError("Unsupported or cyclic descendant relationship"),
      502: eveError("Remote stream media type or response was invalid"),
    },
  });
  add("get", "/eve/v1/session/{parentSessionId}/subagents/{callId}/{childSessionId}/stream", "Read a bound remote child stream", {
    tags: ["eve · framework internal"],
    security: eveSessionSecurity,
    description: `eve verifies the recorded binding across all three IDs before reading from the remote deployment. Uses a child-local cursor; this adapter forwards startIndex and includeTailIndex but does not forward follow. ${streamDescription}`,
    request: { params: z.object({ parentSessionId: id, callId: id, childSessionId: id }), query: z.object(streamStart) },
    responses: {
      200: streamResponse("Remote child records", { remote: true }), ...streamErrors,
      409: eveError("Remote protocol mismatch or remote session unavailable"),
      500: eveError("Missing internal proxy dispatch context"),
      502: eveError("Remote stream media type or response was invalid"),
      default: eveError("Other error status returned by the remote stream service"),
    },
  });
  add("get", "/eve/v1/session/{sessionId}/stubs", "Check access to eve eval stub verification", {
    tags: ["eve · eval internal"],
    security: eveSessionSecurity,
    description: "The framework route requires an explicit allowToolStubs auth grant. Pearl's configured channel authenticators do not grant it.",
    request: { params: sessionParams },
    responses: { 401: eveUnauthorized, 403: eveError("Tool stubbing is not permitted for this caller") },
  });
}

const callbackType = z.enum([
  "interaction.opened", "interaction.settled", "response.admitted", "response.settled",
]);
// JSON payloads are passed through to eve; don't recurse through a Zod lazy
// schema here because the path generator expands inline schemas recursively.
const jsonValue = z.union([z.null(), bool, z.number(), str, z.array(z.unknown()), object]);
const callbackOutcome = z.strictObject({
  kind: z.enum(["parked", "terminal"]),
  result: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("succeeded"), output: jsonValue }),
    z.strictObject({ kind: z.literal("failed"), error: jsonValue }),
    z.strictObject({ kind: z.literal("cancelled") }),
  ]),
  usageDelta: z.object({
    cacheReadTokens: index, cacheWriteTokens: index, inputTokens: index, outputTokens: index,
    costUsd: z.number().nonnegative().optional(),
  }),
});
const relayCallback = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("turn.completed"), callId: id, subagentName: id, outcome: callbackOutcome, output: jsonValue.optional() }),
  z.object({ kind: z.literal("turn.failed"), callId: id, subagentName: id, outcome: callbackOutcome, error: jsonValue }),
  z.object({
    kind: z.literal("subagent-interaction"), callId: id, childSessionId: id, subagentName: id,
    route: z.looseObject({ childContinuationToken: id }).optional(),
    events: z.array(z.looseObject({ type: callbackType, data: object })),
  }),
  z.object({
    kind: z.literal("subagent-input-request"), callId: id, childSessionId: id, subagentName: id,
    childContinuationToken: id, event: object,
  }),
  z.object({
    kind: z.literal("subagent-authorization-event"), callId: id, childSessionId: id, subagentName: id, event: object,
  }),
]);

function registerEveCallbacks(add) {
  const tags = ["eve · provider and framework callbacks"];
  const capability = id.describe("Opaque callback secret; supplied by the originating flow. Treat as a credential.");
  const providerFields = z.looseObject({ code: str.optional(), error: str.optional(), state: str.optional() });
  const callbackBody = {
    required: false,
    content: {
      "application/x-www-form-urlencoded": { schema: providerFields },
      "text/plain": { schema: { type: "string" } },
      "application/json": { schema: {} },
    },
  };
  for (const method of ["get", "post"]) {
    add(method, "/eve/v1/connections/{name}/callback/{attemptId}/{token}", "Return from connection authorization", {
      tags, security: publicAccess,
      description: "For callbacks to a pending eve authorization attempt, using its issued URL instead of Pearl session auth. Provider-specific query fields are forwarded; POST also preserves the raw body and merges form fields when URL-encoded. The HTML page only acknowledges callback delivery; the session reports the authorization outcome.",
      request: {
        params: z.object({ name: id, attemptId: id, token: capability }),
        query: providerFields,
        ...(method === "post" && { body: callbackBody }),
      },
      responses: {
        200: cache(text("Authorization completion page", "text/html")),
        400: eveError("Missing connection or attempt coordinates"),
        404: eveError("No matching pending connection callback"),
      },
    });
    add(method, "/eve/v1/connections/{name}/callback/{token}", "Reject an expired legacy connection callback", {
      tags, security: publicAccess, deprecated: true,
      description: "Pre-upgrade authorization links cannot be resumed. Request authorization again from the originating app.",
      request: { params: z.object({ name: id, token: capability }) },
      responses: { 410: eveError("Authorization link predates the session upgrade") },
    });
  }
  add("post", "/eve/v1/callback/{token}", "Deliver an eve session callback", {
    tags, security: publicAccess,
    description: "Framework-to-framework callback to an issued pending hook, not a Pearl client endpoint. The token scopes delivery instead of a Pearl session credential. Payloads are eve protocol-specific: turn results, interaction relays, or supported legacy protocol-2 events. An empty interaction relay is acknowledged without delivery.",
    request: {
      params: z.object({ token: capability }),
      query: z.object({ eveRemoteProtocol: z.int().positive().optional() }),
      body: body(relayCallback),
    },
    responses: { 202: json("Acknowledged", ok), 400: eveError("Invalid JSON or callback payload"),
      404: eveError("Callback is not pending") },
  });
  add("post", "/eve/v1/slack", "Receive a verified Slack webhook", {
    tags, security: [{ connectWebhookOidc: [] }],
    description: "Slack delivery forwarded by Vercel Connect, not a chat REST endpoint. Pearl verifies the Connect delivery's Vercel OIDC bearer credential, not a native Slack signature or a Pearl session. Events and URL verification use JSON; interactions use URL-encoded forms. Acknowledgment can precede asynchronous handling and is not an agent reply.",
    request: {
      body: {
        required: true,
        content: {
          "application/json": { schema: z.looseObject({
            type: str, challenge: str.optional(), event: object.optional(), event_id: str.optional(),
          }) },
          "application/x-www-form-urlencoded": { schema: z.looseObject({
            payload: str.optional().describe("JSON-encoded Slack interaction"),
            command: str.optional(),
          }) },
        },
      },
    },
    responses: {
      200: {
        description: "Acknowledgment, URL verification challenge, or Slack interaction response",
        content: {
          "text/plain": { schema: { type: "string" } },
          "application/json": { schema: object },
        },
      },
      401: text("Inbound verification failed"),
    },
  });
}

export function registerContracts(registry) {
  registry.registerComponent("securitySchemes", "pearlPasswordSessionCookie", {
    type: "apiKey", in: "cookie", name: "eve_chat_session",
    description: "Pearl session cookie issued in deployment password mode; distinct from the Better Auth session cookie.",
  });
  registry.registerComponent("securitySchemes", "eveVercelOidc", {
    type: "http", scheme: "bearer", bearerFormat: "JWT",
    description: "Vercel OIDC token accepted by the eve channel for this project. Operations may also restrict the authenticated principal type.",
  });
  registry.registerComponent("securitySchemes", "connectWebhookOidc", {
    type: "http", scheme: "bearer", bearerFormat: "JWT",
    description: "Unexchanged Vercel OIDC token for the current project and environment, attached by Vercel Connect to forwarded Slack deliveries.",
  });
  const add = (method, path, summary, operation) => registry.registerPath({
    method, path, summary, tags: ["Chat · Pearl app"], security: signedIn, ...operation,
  });
  registerChat(add);
  registerComposer(add);
  registerAutomations(add);
  registerEveSessions(add);
  registerEveCallbacks(add);
}
