import { z } from "zod";
import { macCancelInput, macRegisterInput, macResultInput } from "../../lib/mac-bridge/contract.ts";

const json = schema => ({ "application/json": { schema } });
const response = (description, schema) => ({ description, content: json(schema) });
const error = description => response(description, z.object({ error: z.string() }));
const body = schema => ({ required: true, content: json(schema) });
const device = z.object({ "x-pearl-mac-device": z.uuid(), "x-pearl-mac-secret": z.string() });
const id = z.object({ id: z.uuid() });
const ok = z.object({ ok: z.literal(true) });

export function registerContracts(registry) {
  const add = (method, path, summary, request, responses) => registry.registerPath({
    method, path, summary, tags: ["Mac bridge · internal"],
    description: "Available only when PEARL_MAC_BRIDGE=1.",
    security: [{ pearlBearer: [] }],
    ...(request && { request }),
    responses: { 401: error("Sign-in required"), 404: error("Mac bridge disabled"), 503: error("Unavailable"), ...responses },
  });
  const unregistered = { 403: error("Device not registered") };
  add("get", "/api/mac-bridge", "Check whether the Mac bridge is enabled", null,
    { 200: response("Enabled", z.object({ enabled: z.literal(true), version: z.number() })) });
  add("post", "/api/mac-bridge/devices", "Register this Mac", { body: body(macRegisterInput) },
    { 200: response("Device credentials", z.object({ deviceId: z.uuid(), deviceSecret: z.string() })), 400: error("Invalid device") });
  add("delete", "/api/mac-bridge/devices", "Remove this Mac", { headers: device },
    { 200: response("Removed", ok), ...unregistered });
  add("get", "/api/mac-bridge/stream", "Watch queued Mac operations", { headers: device },
    { 200: { description: "Server-sent operations events", content: { "text/event-stream": { schema: { type: "string" } } } }, ...unregistered });
  add("get", "/api/mac-bridge/operations", "List queued and cancelled Mac operations", { headers: device },
    { 200: response("Operations", z.object({ queued: z.array(z.uuid()), cancelled: z.array(z.uuid()), active: z.boolean() })), ...unregistered });
  add("post", "/api/mac-bridge/operations/{id}/claim", "Claim a Mac operation", { headers: device, params: id },
    { 200: response("Claimed operation", z.object({ operation: z.looseObject({ id: z.uuid(), tool: z.string() }) })), 409: error("Unavailable"), ...unregistered });
  add("post", "/api/mac-bridge/operations/{id}/result", "Return a Mac operation result", { headers: device, params: id, body: body(macResultInput) },
    { 200: response("Stored", ok), 400: error("Invalid result"), 409: error("Unavailable"), 413: error("Too large"), ...unregistered });
  add("post", "/api/mac-bridge/cancel", "Cancel Mac operations or revoke access", { headers: device, body: body(macCancelInput) },
    { 200: response("Cancelled", z.object({ cancelled: z.number() })), 400: error("Invalid cancellation"), ...unregistered });
  registry.registerPath({
    method: "post", path: "/api/automations/mac-bridge-wake", summary: "Wake a waiting mac_wait tool",
    tags: ["Mac bridge · internal"], security: [],
    description: "Server-to-server wake-up authenticated by a per-operation token.",
    request: { body: body(z.object({ id: z.uuid(), token: z.string() })) },
    responses: { 200: response("Woken", ok), 404: error("Unknown operation") },
  });
}
