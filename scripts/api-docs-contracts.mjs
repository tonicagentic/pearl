import { OpenAPIRegistry, OpenApiGeneratorV31, extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { MAX_CHAT_MESSAGE_CHARS } from "../lib/chat/limits.ts";
import { chatWriteGuard, chatSessionInput } from "../lib/db/chat-write.ts";
import { prepareChatInput } from "../lib/db/prepare-chat.ts";
import { WORK_MODES } from "../lib/work-mode.ts";

extendZodWithOpenApi(z);

const registry = new OpenAPIRegistry();
const workMode = z.enum(WORK_MODES.map(({ key }) => key));
const specialist = z.enum(WORK_MODES.map(({ key }) => key).filter(key => key !== "auto"));
const json = schema => ({ "application/json": { schema } });
const response = (description, schema) => ({ description, content: json(schema) });
const error = description => response(description, z.object({ error: z.string() }));
const body = schema => ({ required: true, content: json(schema) });
const signedIn = [{ pearlSessionCookie: [] }, { pearlBearer: [] }];
const ok = z.object({ ok: z.literal(true), title: z.string().optional() });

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
  description: "Creates or updates a chat without calling the model. Reuse the same request ID and payload when retrying after a lost response. Rate limiting is reported inside HTTP 200.",
  security: signedIn,
  request: { body: body(prepareChatInput.extend({
    builtinSpecialistKey: specialist.nullish(),
    workMode: workMode.optional(),
    message: z.string().max(MAX_CHAT_MESSAGE_CHARS).optional()
      .openapi({ description: "Limit applies to Unicode code points after trimming." }),
  })) },
  responses: {
    200: response("Prepared chat or rate-limit decision", z.union([
      z.object({
        allowed: z.literal(true),
        chat: z.object({ id: z.string(), title: z.string(), projectId: z.string().nullable(), workMode }),
      }),
      z.object({ allowed: z.literal(false), message: z.string(), retryAfter: z.number().describe("Seconds") }),
    ])),
    400: error("Invalid message or chat"),
    401: error("No authenticated viewer"),
    409: error("The chat, writer or retry receipt no longer matches"),
    503: error("Database-backed chat is unavailable"),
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

export function generatePearlPaths() {
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: "3.1.1",
    info: { title: "Pearl", version: "1" },
  }).paths;
}
