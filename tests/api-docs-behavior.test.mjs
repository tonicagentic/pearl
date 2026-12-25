import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { after, before, mock, test } from "node:test";
import { eveChannel } from "eve/channels/eve";
import { z } from "zod";
import spec from "../lib/api-docs/openapi.generated.json" with { type: "json" };

const origin = "https://pearl.test";
const authorization = "Bearer offline-fixture";
const drivePath = "/api/drive/files/{fileId}";
const evePath = "/eve/v1/session/{sessionId}/stream";
const verifyPath = "/verify-email";

before(() => {
  mock.method(globalThis, "fetch", () => assert.fail("Route contract tests must not use the network"));
});
after(() => mock.restoreAll());

function documentedResponse(path, response, status) {
  assert.equal(response.status, status, path);
  const contract = spec.paths[path]?.get?.responses[status];
  assert.ok(contract, `GET ${path} must document ${status}`);
  return contract;
}

function documentedMedia(response, contract, expectedType, { allowWildcard = false } = {}) {
  const type = response.headers.get("content-type")?.split(";", 1)[0];
  assert.equal(type, expectedType);
  const media = contract.content?.[type] ?? (allowWildcard ? contract.content?.["*/*"] : undefined);
  assert.ok(media?.schema, `Response must document ${type}`);
  return media;
}

function documentedHeader(response, contract, name) {
  const value = response.headers.get(name);
  assert.notEqual(value, null, `Missing ${name} header`);
  const schema = contract.headers?.[name]?.schema;
  assert.ok(schema, `Response must document ${name}`);
  if (schema.type === "integer") {
    assert.match(value, /^-?\d+$/);
    z.fromJSONSchema(schema).parse(Number(value));
  } else {
    z.fromJSONSchema(schema).parse(value);
  }
  return value;
}

async function documentedJson(path, response, status) {
  const contract = documentedResponse(path, response, status);
  const { schema } = documentedMedia(response, contract, "application/json");
  const body = await response.json();
  z.fromJSONSchema(schema).parse(body);
  return body;
}

const streamRoute = eveChannel({
  auth: (request) => request.headers.get("authorization") === authorization
    ? { authenticator: "fixture", principalId: "test-viewer", principalType: "user" }
    : null,
}).routes.find((route) => route.method === "GET" && route.path === "/eve/v1/session/:sessionId/stream");

const sessionId = "test-session";
const storedLines = [
  {
    at: "2026-07-27T18:04:11.912Z",
    facts: [
      { type: "session.started", data: {} },
      { type: "delivery.admitted", data: { deliveryId: "delivery_0" } },
    ],
  },
  { progress: { type: "content.delta", data: { partId: "part_0", delta: "Hello" } } },
];

function guideExample(file, fence) {
  const guide = readFileSync(new URL(`../app/docs/api/content/${file}.mdx`, import.meta.url), "utf8");
  const start = "```" + fence + "\n";
  assert.ok(guide.includes(start), `${file} must include a ${fence} example`);
  return guide.split(start)[1].split("```")[0];
}

test("the chat guide's text, photo and model example fits both eve send routes", () => {
  const body = JSON.parse(guideExample("send-a-chat-turn", "json"));
  for (const path of ["/eve/v1/session", "/eve/v1/session/{sessionId}"]) {
    const schema = spec.paths[path]?.post?.requestBody?.content?.["application/json"]?.schema;
    assert.ok(schema, `POST ${path} must document its JSON request`);
    // Zod's converter does not support dependentRequired on session creation.
    const { dependentRequired, ...shape } = schema;
    assert.deepEqual(z.fromJSONSchema(shape).parse(body), body);
    for (const [key, required] of Object.entries(dependentRequired ?? {})) {
      if (!Object.hasOwn(body, key)) continue;
      for (const field of required) assert.ok(Object.hasOwn(body, field), `${key} requires ${field}`);
    }
  }
});

test("the memory guide shows a pin operation with a revision precondition", () => {
  const body = JSON.parse(guideExample("memory", "json"));
  const { schema } = spec.paths["/api/memory"].post.requestBody.content["application/json"];
  assert.deepEqual(z.fromJSONSchema(schema).parse(body), body);
  assert.equal(body.op, "pin");
  assert.ok(Number.isInteger(body.expectedRevision));
});

test("the cloud coding guide shows a valid prewarmed Code preparation", () => {
  const body = JSON.parse(guideExample("cloud-coding", "json"));
  const { schema } = spec.paths["/api/chats/prepare"].post.requestBody.content["application/json"];
  const prepare = z.fromJSONSchema(schema);
  assert.deepEqual(prepare.parse(body), body);
  assert.equal(body.workMode, "coder");
  assert.equal(body.session.streamIndex, 0);
  assert.ok(body.projectId && body.codeWorkspace.roots.length);

  const ref = "Release/Next";
  const [root] = body.codeWorkspace.roots;
  root.ref = ref;
  assert.deepEqual(prepare.parse(body), body);

  const { schema: patchSchema } = spec.paths["/api/projects/{id}/code"].patch
    .requestBody.content["application/json"];
  const patch = { root: { id: root.id, defaultRef: ref } };
  assert.deepEqual(z.fromJSONSchema(patchSchema).parse(patch), patch);
});

test("the streaming guide shows valid stored lines and a transport frame", () => {
  const example = guideExample("streaming-and-retries", "ndjson");
  assert.ok(example.endsWith("\n"));
  const records = example.slice(0, -1).split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(records, [...storedLines, { $eve: "heartbeat" }]);
  const media = spec.paths[evePath].get.responses[200].content["application/x-ndjson"];
  const schema = z.fromJSONSchema(media["x-pearl-ndjson-line-schema"]);
  for (const record of records) schema.parse(record);
});

test("the thread-list guide shows a complete SSE snapshot with the chat-page shape", () => {
  const example = guideExample("thread-list-and-notifications", "sse");
  const frame = example.match(/^event: chats\ndata: (.+)\n\n$/);
  assert.ok(frame, "The SSE frame must end with a blank line");
  const { emittedAt, ...page } = JSON.parse(frame[1]);
  z.iso.datetime().parse(emittedAt);
  const { schema } = spec.paths["/api/chats"].get.responses[200].content["application/json"];
  z.fromJSONSchema(schema).parse(page);
});

// Keep eve's real auth, cursor handling and wire encoder, with only storage in memory.
const sessionRegistry = new Map([[sessionId, {
  id: sessionId,
  getStreamTailIndex: async () => storedLines.length - 1,
  getLineStream: async ({ startIndex, follow }) => new ReadableStream({
    start(controller) {
      for (const line of storedLines.slice(startIndex)) controller.enqueue(line);
      // When following, only eve's captured-tail bound should finish the read.
      if (!follow) controller.close();
    },
  }),
}]]);

function readEve(query, { signedIn = true, attachSession = (id) => sessionRegistry.get(id) } = {}) {
  assert.ok(streamRoute, "eve must register the stream route");
  return streamRoute.handler(new Request(`${origin}/eve/v1/session/${sessionId}/stream${query}`, {
    headers: signedIn ? { authorization } : {},
    signal: AbortSignal.timeout(2_000),
  }), { attachSession, params: { sessionId } });
}

test("eve stream rejects a missing session credential and a malformed cursor", async () => {
  const denied = await readEve("", {
    signedIn: false,
    attachSession: () => assert.fail("Unauthorized reads must not attach a session"),
  });
  const contract = documentedResponse(evePath, denied, 401);
  assert.equal(documentedHeader(denied, contract, "WWW-Authenticate"), "Bearer");
  assert.equal(documentedHeader(denied, contract, "Cache-Control"), "no-store");
  assert.equal((await documentedJson(evePath, denied, 401)).ok, false);

  const malformed = await readEve("?startIndex=not-a-number");
  const body = await documentedJson(evePath, malformed, 400);
  assert.match(body.error, /startIndex/i);
});

test("eve serves documented NDJSON and resumes by stored line, not by fact", async () => {
  async function readLines(query) {
    const response = await readEve(query);
    const contract = documentedResponse(evePath, response, 200);
    const media = documentedMedia(response, contract, "application/x-ndjson");
    assert.equal(documentedHeader(response, contract, "x-eve-session-id"), sessionId);
    assert.equal(documentedHeader(response, contract, "x-eve-stream-format"), "ndjson");
    assert.equal(documentedHeader(response, contract, "x-eve-stream-version"), "27");
    assert.equal(documentedHeader(response, contract, "x-eve-stream-tail-index"), "1");
    const wire = await response.text();
    assert.ok(wire.endsWith("\n"), "NDJSON records must end with a newline");
    z.fromJSONSchema(media.schema).parse(wire);
    const schema = media["x-pearl-ndjson-line-schema"];
    assert.ok(schema, "The contract must describe each NDJSON record");
    const parser = z.fromJSONSchema(schema);
    const records = wire.slice(0, -1).split("\n").map((line) => JSON.parse(line));
    for (const record of records) parser.parse(record);
    return records.filter((record) => record.$eve !== "heartbeat");
  }

  assert.deepEqual(await readLines("?includeTailIndex=1"), storedLines);
  assert.deepEqual(await readLines("?follow=false&startIndex=1"), storedLines.slice(1));
  assert.deepEqual(await readLines("?follow=false&startIndex=-1"), storedLines.slice(1));
});

const nativeFile = {
  id: "fixtureDoc12345",
  name: "Meeting notes",
  mimeType: "application/vnd.google-apps.document",
  modifiedTime: null,
  webViewLink: null,
  size: null,
  owner: null,
};
const mediaFileId = "fixtureAudio123";
const driveStub = `data:text/javascript,${encodeURIComponent(`
  import assert from "node:assert/strict";
  export const getSetupStatus = async () => ({ appReady: true });
  export const getServerViewer = async (_setup, headers) =>
    headers.get("authorization") === ${JSON.stringify(authorization)} ? { id: "fixture-viewer" } : null;
  export const resolveDriveToken = async () => ({ ok: true, token: "fixture-drive-token" });
  const doc = ${JSON.stringify(nativeFile)};
  export const getDriveFileMetadata = async (_token, id) => {
    if (id === doc.id) return doc;
    assert.equal(id, ${JSON.stringify(mediaFileId)});
    return { ...doc, id, name: "sample.m4a", mimeType: "audio/mp4", size: "20" };
  };
  export const exportDriveFileText = async (_token, file) => {
    assert.equal(file.id, doc.id);
    return "Offline export";
  };
  export const openDriveFileMedia = async (_token, file, { range }) => {
    assert.equal(file.id, ${JSON.stringify(mediaFileId)});
    assert.equal(range, "bytes=0-3");
    return new Response(Uint8Array.of(1, 2, 3, 4), {
      status: 206,
      headers: { "content-length": "4", "content-range": "bytes 0-3/20" },
    });
  };
`)}`;
const driveDependencies = new Set(["@/lib/setup", "@/lib/session", "@/lib/agent/drive-api"]);
const hooks = registerHooks({
  resolve(name, context, next) {
    if (driveDependencies.has(name)) return { shortCircuit: true, url: driveStub };
    return next(name === "next/server" ? "next/server.js" : name, context);
  },
});
const [{ GET: readDrive }, { GET: verifyEmail }] = await Promise.all([
  import("../app/api/drive/files/[fileId]/route.ts"),
  import("../app/verify-email/route.ts"),
]).finally(() => hooks.deregister());

function driveRequest(fileId, query = "", headers = { authorization }) {
  return readDrive(new Request(`${origin}/api/drive/files/${fileId}${query}`, { headers }), {
    params: Promise.resolve({ fileId }),
  });
}

test("Drive reports a documented JSON error for an unsigned request", async () => {
  const response = await driveRequest(nativeFile.id, "", {});
  assert.match((await documentedJson(drivePath, response, 401)).error, /sign(ed)? in/i);
});

test("Drive metadata takes priority and native downloads require a text export", async () => {
  const metadata = await driveRequest(nativeFile.id, "?meta=1&download=1");
  assert.deepEqual(await documentedJson(drivePath, metadata, 200), { file: nativeFile });

  const unsupported = await driveRequest(nativeFile.id, "?download=1");
  assert.match((await documentedJson(drivePath, unsupported, 415)).error, /exported as text/i);

  const exported = await driveRequest(nativeFile.id, "?download=1&export=text");
  const contract = documentedResponse(drivePath, exported, 200);
  const media = documentedMedia(exported, contract, "text/plain");
  assert.match(exported.headers.get("content-type"), /charset=utf-8/i);
  assert.match(documentedHeader(exported, contract, "Content-Disposition"), /^attachment;/);
  assert.equal(documentedHeader(exported, contract, "Cache-Control"), "private, no-store");
  const text = await exported.text();
  z.fromJSONSchema(media.schema).parse(text);
  assert.equal(text, "Offline export");
});

test("Drive's documented partial response preserves the original type, range and bytes", async () => {
  const partial = await driveRequest(mediaFileId, "", { authorization, range: "bytes=0-3" });
  const contract = documentedResponse(drivePath, partial, 206);
  documentedMedia(partial, contract, "audio/mp4", { allowWildcard: true });
  assert.equal(documentedHeader(partial, contract, "Content-Range"), "bytes 0-3/20");
  assert.equal(documentedHeader(partial, contract, "Content-Length"), "4");
  assert.deepEqual(new Uint8Array(await partial.arrayBuffer()), Uint8Array.of(1, 2, 3, 4));
});

test("the verification entry point emits documented same-origin redirects without following them", async () => {
  const response = verifyEmail(new Request(`${origin}${verifyPath}?token=fixture%2Btoken`));
  const contract = documentedResponse(verifyPath, response, 307);
  const location = new URL(documentedHeader(response, contract, "Location"));
  assert.equal(location.origin, origin);
  assert.equal(location.pathname, "/api/auth/verify-email");
  assert.equal(location.searchParams.get("token"), "fixture+token");
  assert.equal(location.searchParams.get("callbackURL"), `${origin}/?emailVerification=complete`);
  assert.equal(await response.text(), "");

  const missing = verifyEmail(new Request(`${origin}${verifyPath}?token=%20`));
  const missingContract = documentedResponse(verifyPath, missing, 307);
  assert.equal(documentedHeader(missing, missingContract, "Location"), `${origin}/?emailVerification=missing`);
  assert.equal(await missing.text(), "");
});
