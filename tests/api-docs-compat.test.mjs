import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkCompatibility } from "../scripts/api-docs-compat.mjs";

const v1 = "/api/v1/example";
const prepare = "/api/chats/prepare";
const sync = "/api/chats/{id}/sync";
const stream = "/api/chats/stream";
const str = { type: "string" };
const json = schema => ({ content: { "application/json": { schema } } });
const success = { description: "OK", ...json(str) };
const operation = (fields = {}) => ({ "x-pearl-coverage": "verified", responses: { 200: success }, ...fields });
const schema = (properties, required = []) => ({ type: "object", properties, required });
const spec = (fields = {}) => ({ openapi: "3.1.1", paths: { [v1]: { post: operation(fields) } } });
const query = (name, required = false, schema = str) => ({ name, in: "query", required, schema });

test("first rollout and newly verified operations have no prior contract", () => {
  const previous = {
    paths: {
      [v1]: { post: operation({ "x-pearl-coverage": "inventory-only" }) },
      "/api/chats/history": { post: operation() },
      "/api/auth/get-session": { get: operation({ "x-pearl-coverage": "vendor-generated" }) },
      [stream]: { post: operation() }, // Only GET is the reviewed chat-stream contract.
      "/api/v10/example": { post: operation() },
    },
  };
  checkCompatibility(null, spec());
  checkCompatibility(previous, spec({ security: [{ bearer: [] }] }));
});

test("removing a protected path, method, or verification fails", () => {
  const previous = {
    paths: {
      [v1]: { post: operation() },
      [prepare]: { post: operation() },
      [sync]: { post: operation() },
      [stream]: { get: operation() },
    },
  };
  const current = {
    paths: {
      [v1]: { get: operation() },
      [prepare]: { post: operation({ "x-pearl-coverage": "inventory-only" }) },
      [sync]: { post: operation() },
    },
  };
  assert.throws(() => checkCompatibility(previous, current), error => {
    assert.match(error.message, /POST \/api\/v1\/example: operation removed/);
    assert.match(error.message, /POST \/api\/chats\/prepare: verified contract removed/);
    assert.match(error.message, /GET \/api\/chats\/stream: operation removed/);
    assert.doesNotMatch(error.message, /sync/);
    return true;
  });
});

test("removing a success status or format fails; additions and prose do not", () => {
  const sse = { description: "SSE", content: { "text/event-stream": { schema: str } } };
  const previous = spec({ responses: { 200: success, 202: sse, 204: { description: "No body" } } });
  assert.throws(() => checkCompatibility(previous, spec({ responses: { 200: sse, 204: {} } })), error => {
    assert.match(error.message, /success response 200: media type application\/json removed/);
    assert.match(error.message, /success response 202 removed/);
    return true;
  });
  checkCompatibility(previous, spec({
    summary: "Edited summary",
    responses: {
      200: { ...success, description: "Edited description", content: { ...success.content, ...sse.content } },
      202: sse,
      204: {},
      206: success,
      404: success,
    },
  }));
  checkCompatibility(spec(), spec({ responses: { "2XX": success } }));
  assert.throws(() => checkCompatibility(spec({ responses: { "2XX": success } }),
    spec({ responses: { "2XX": success, 200: sse } })), /success response 200: media type application\/json removed/);
});

test("detects newly required inputs, including inherited parameters and defaulted body fields", () => {
  const previous = spec({
    parameters: [query("cursor"), query("inherited", true)],
    requestBody: json(schema({ id: { type: ["string", "null"], default: null } })),
  });
  const current = spec({
    parameters: [query("cursor", true), query("filter", true)],
    requestBody: { required: true, ...json(schema({ id: { type: ["string", "null"], default: null } }, ["id"])) },
  });
  current.paths[v1].parameters = [query("inherited", true)];
  assert.throws(() => checkCompatibility(previous, current), error => {
    assert.match(error.message, /query cursor: parameter became required/);
    assert.match(error.message, /query filter: parameter became required/);
    assert.match(error.message, /request body became required/);
    assert.match(error.message, /application\/json\.id: request field became required/);
    assert.doesNotMatch(error.message, /inherited/);
    return true;
  });
  const overridden = spec({ parameters: [query("cursor")] });
  overridden.paths[v1].parameters = [query("cursor", true)];
  checkCompatibility(spec({ parameters: [query("cursor")] }), overridden);
  checkCompatibility(spec(), spec({ parameters: [{ ...query("Authorization", true), in: "header" }] }));
});

test("recognizes range coverage without accepting request media narrowing", () => {
  const accepts = media => spec({ requestBody: { content: { [media]: { schema: str } } } });
  checkCompatibility(accepts("Application/JSON"), accepts("application/*"));
  assert.throws(() => checkCompatibility(accepts("application/*"), accepts("application/json")),
    /request body: media type application\/\* removed/);
  const override = accepts("application/*");
  override.paths[v1].post.requestBody.content["application/json"] = { schema: { type: "integer" } };
  assert.throws(() => checkCompatibility(accepts("application/*"), override),
    /request body application\/json: request type narrowed/);
});

test("uses OR within the security array and AND within each requirement", () => {
  const sessionOrToken = spec({ security: [{ cookie: [] }, { token: ["read"] }] });
  assert.throws(() => checkCompatibility(sessionOrToken, spec({ security: [{ token: ["read"] }] })), /authentication/);
  assert.throws(() => checkCompatibility(sessionOrToken,
    spec({ security: [{ cookie: [], token: ["read"] }, { token: ["read", "write"] }] })), /authentication/);
  checkCompatibility(sessionOrToken, spec({ security: [{ token: [] }, { cookie: [] }, { other: [] }] }));
  checkCompatibility(spec({ security: [{ cookie: [], token: [] }, { cookie: [] }] }), spec({ security: [{ cookie: [] }] }));
  checkCompatibility(sessionOrToken, spec({ security: [] }));

  const inherited = fields => ({ ...spec(fields), security: [{ cookie: [] }] });
  checkCompatibility(inherited(), inherited({ security: [{ cookie: [] }, {}] }));
  assert.throws(() => checkCompatibility(inherited({ security: [] }), inherited()), /authentication/);
  assert.throws(() => checkCompatibility(inherited({ security: [{ cookie: [] }, {}] }), inherited()), /authentication/);
});

test("security component renames and descriptive edits are allowed, credential changes are not", () => {
  const bearer = ({ name = "token", header = "Authorization", description } = {}) => ({
    ...spec({ security: [{ [name]: [] }] }),
    components: { securitySchemes: { [name]: { type: "apiKey", in: "header", name: header, description } } },
  });
  checkCompatibility(bearer(), bearer({ name: "primary", header: "authorization", description: "Updated" }));
  assert.throws(() => checkCompatibility(bearer(), bearer({ header: "x-pearl-token" })), /authentication/);
});

test("compares response and request schema changes in opposite directions", () => {
  const withSchemas = (input, output) => spec({
    requestBody: json(schema({ text: input })),
    responses: { 200: { description: "OK", ...json(schema({ text: output }, ["text"])) } },
  });
  const nullable = { type: ["string", "null"] };
  assert.throws(() => checkCompatibility(withSchemas(nullable, str), withSchemas(str, nullable)), error => {
    assert.match(error.message, /request body application\/json\.text: request type narrowed/);
    assert.match(error.message, /success response 200 application\/json\.text: success response type widened/);
    return true;
  });
  checkCompatibility(withSchemas(str, nullable), withSchemas(nullable, str));
  const nullableUnion = { anyOf: [str, { type: "null" }] };
  checkCompatibility(withSchemas(nullable, nullable), withSchemas(nullableUnion, nullableUnion));
  assert.throws(() => checkCompatibility(withSchemas(nullableUnion, str), withSchemas(str, str)), /request type narrowed/);
  const one = { type: "string", const: "a" };
  const two = { type: "string", enum: ["a", "b"] };
  checkCompatibility(withSchemas(one, two), withSchemas(two, one));
  assert.throws(() => checkCompatibility(withSchemas(two, one), withSchemas(one, two)), /request values narrowed/);
  checkCompatibility(withSchemas({ type: "integer" }, { type: "number" }),
    withSchemas({ type: "number" }, { type: "integer" }));
  // In 3.1 the enum still restricts the allowed values, despite a nullable type.
  checkCompatibility(withSchemas(one, one), withSchemas({ ...nullable, enum: ["a"] }, { ...nullable, enum: ["a"] }));
});

test("new optional fields and default annotations pass, weakening a success guarantee fails", () => {
  const request = shape => ({ requestBody: json(shape) });
  const response = shape => ({ responses: { 200: { description: "OK", ...json(shape) } } });
  checkCompatibility(spec({
    ...request(schema({ count: { type: "integer", default: 1 } })),
    ...response(schema({ id: str }, ["id"])),
  }), spec({
    ...request(schema({ count: { type: "integer", default: 2 }, note: str, serverId: { ...str, readOnly: true } }, ["serverId"])),
    ...response(schema({ id: str, helpful: str }, ["id"])),
    parameters: [query("cursor")],
  }));
  assert.throws(() => checkCompatibility(spec(response(schema({ id: str }, ["id"]))),
    spec(response(schema({ id: str })))), /id: success response field no longer guaranteed/);
});

test("resolves renamed local refs and checks recursive schemas without looping", () => {
  function linked(name, value) {
    const ref = `#/components/schemas/${name.replaceAll("/", "~1")}`;
    const doc = spec({
      parameters: [{ $ref: "#/components/parameters/cursor" }],
      requestBody: { $ref: "#/components/requestBodies/payload" },
      responses: { 200: { $ref: "#/components/responses/result" } },
    });
    doc.components = {
      parameters: { cursor: query("cursor") },
      requestBodies: { payload: json({ $ref: ref, description: "Linked payload" }) },
      responses: { result: { description: "OK", ...json({ $ref: ref }) } },
      schemas: { [name]: schema({ children: { type: "array", items: { $ref: ref } }, value }) },
    };
    return doc;
  }
  checkCompatibility(linked("Old", str), linked("New/Node", str));
  assert.throws(() => checkCompatibility(linked("Old", str), linked("New/Node", { type: "integer" })),
    /application\/json\.value: request type narrowed/);
});

test("checks disjoint tagged variants without pairing branches by their positions", () => {
  const variant = (kind, fields = {}, required = []) => schema({ kind: { const: kind }, ...fields }, ["kind", ...required]);
  const list = variant("list", { cursor: str });
  const detail = variant("detail");
  const request = (...oneOf) => spec({ requestBody: json({ oneOf }) });
  const response = (...anyOf) => spec({ responses: { 200: { description: "OK", ...json({ anyOf }) } } });
  checkCompatibility(request(list, detail), request(detail, list, variant("other")));
  assert.throws(() => checkCompatibility(request(list, detail), request(detail)), /variant "list": request variant removed/);
  assert.throws(() => checkCompatibility(request(list, detail), request(detail, variant("list", { cursor: str }, ["cursor"]))),
    /variant "list"\.cursor: request field became required/);
  assert.throws(() => checkCompatibility(response(list, detail), response(detail, list, variant("other"))),
    /variant "other": new success response variant/);
});

test("the checked-in Pearl artifact passes self-comparison and rollout from an inventory-only v1", () => {
  const artifact = JSON.parse(readFileSync(new URL("../lib/api-docs/openapi.generated.json", import.meta.url), "utf8"));
  checkCompatibility(artifact, structuredClone(artifact));
  const baseline = structuredClone(artifact);
  for (const [path, item] of Object.entries(baseline.paths)) {
    if (path.startsWith("/api/v1/")) {
      for (const operation of Object.values(item)) {
        if (operation?.["x-pearl-coverage"] === "verified") operation["x-pearl-coverage"] = "inventory-only";
      }
    }
  }
  checkCompatibility(baseline, artifact);
});
