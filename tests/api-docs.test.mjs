import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { auth } from "../lib/auth.ts";
import { canReadApiDocs } from "../lib/api-docs/access.ts";
import { filterCatalogEntries, partitionApiPaths } from "../lib/api-docs/portal.ts";
import { collectInventory, exportedMethods, nextRoutePath } from "../scripts/api-docs-inventory.mjs";
import { checkBaselineGrowth, checkCoverage } from "../scripts/api-docs.mjs";

test("discovers handler declarations, aliases, and re-exports, but not types", () => {
  assert.deepEqual(exportedMethods(`
    export async function GET() {}
    export const DELETE = () => {};
    const handle = () => {};
    export { handle as POST };
    export { PATCH } from "../shared/route";
    export type { PUT } from "./types";
  `, "app/route.ts"), ["GET", "POST", "PATCH", "DELETE"]);
  assert.throws(() => exportedMethods('export * from "../shared/route";', "app/route.ts"), /explicit route exports/);
  assert.equal(nextRoutePath("app/(chat)/@slot/api/chats/[id]/route.ts"), "/api/chats/{id}");
  assert.equal(nextRoutePath("app/route.ts"), "/");
});

test("new methods need docs and deleted methods cannot stay in the backlog", () => {
  const entries = [
    { method: "GET", path: "/api/example", source: "route.ts" },
    { method: "POST", path: "/api/example", source: "route.ts" },
  ];
  const contracts = new Map([["GET /api/example", {}]]);
  assert.throws(() => checkCoverage(entries, contracts, new Map(), ["POST /api/removed"]),
    /^Error: Stale inventory-only baseline: POST \/api\/removed\nMissing API contract: POST \/api\/example/);
  assert.throws(() => checkCoverage(entries, contracts, new Map(), ["GET /api/example", "POST /api/example"]),
    /Remove documented operation from inventory-only baseline/);
  assert.doesNotThrow(() => checkCoverage(entries, contracts, new Map(), ["POST /api/example"]));
});

test("the legacy baseline can shrink but cannot take on new exceptions", () => {
  const previous = ["GET /api/old", "POST /api/old"];
  assert.doesNotThrow(() => checkBaselineGrowth(["GET /api/old"], previous));
  assert.throws(() => checkBaselineGrowth(["GET /api/new"], previous), /New inventory-only exceptions/);
});

test("the artifact has contracts for exactly the Next, Better Auth and eve operations", async () => {
  const { entries } = await collectInventory(fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, ""), auth.api);
  const spec = JSON.parse(await readFile(new URL("../lib/api-docs/openapi.generated.json", import.meta.url)));
  const documented = Object.entries(spec.paths).flatMap(([path, item]) =>
    Object.keys(item).map(method => `${method.toUpperCase()} ${path}`));
  assert.deepEqual(new Set(documented), new Set(entries.map(({ method, path }) => `${method} ${path}`)));
  assert.equal(spec.paths["/api/auth/callback/{id}"].post["x-pearl-coverage"], "vendor-generated");
  assert.equal(spec.paths["/api/automations/{id}"].patch["x-pearl-coverage"], "verified");
  assert.equal(spec["x-pearl-coverage"]["inventory-only"], 0);
  assert.equal(spec["x-pearl-coverage"].verified + spec["x-pearl-coverage"]["vendor-generated"], entries.length);
  for (const { method, path } of entries) {
    const operation = spec.paths[path][method.toLowerCase()];
    assert.ok(["verified", "vendor-generated"].includes(operation["x-pearl-coverage"]), `${method} ${path}`);
  }
  assert.ok(spec.paths["/eve/v1/session/{sessionId}/stream"].get);
  assert.ok(spec.paths["/.well-known/assetlinks.json"].get);
  assert.ok(spec.paths["/api/chats/prepare"].post.requestBody.content["application/json"].schema.properties.requestId);
  assert.ok(spec.paths["/api/chats/{id}/sync"].post.responses[409]);
  assert.ok(spec.paths["/api/chats/stream"].get.responses[200].content["text/event-stream"]);
  assert.deepEqual(spec.servers, [{ url: "/" }]);
});

test("coverage classification keeps reviewed and vendor-generated contracts distinct", async () => {
  const spec = JSON.parse(await readFile(new URL("../lib/api-docs/openapi.generated.json", import.meta.url)));
  const { contracts, reviewed, catalog } = partitionApiPaths(spec.paths);
  assert.equal(reviewed.length, spec["x-pearl-coverage"].verified);
  assert.equal(catalog.filter(entry => entry.coverage === "vendor-generated").length, spec["x-pearl-coverage"]["vendor-generated"]);
  assert.equal(catalog.filter(entry => entry.coverage === "inventory-only").length, spec["x-pearl-coverage"]["inventory-only"]);
  assert.deepEqual(contracts["/api/chats/prepare"].post, spec.paths["/api/chats/prepare"].post);
  assert.equal(contracts["/api/auth/get-session"], undefined);
  assert.ok(catalog.some(entry => entry.path === "/api/auth/get-session" && entry.coverage === "vendor-generated"));
  const search = filterCatalogEntries(catalog, "GET /api/auth/get-session");
  assert.deepEqual(search.map(({ method, path }) => [method, path]), [["get", "/api/auth/get-session"]]);
});

test("hosted docs require a verified, non-anonymous allowlisted account", async () => {
  const headers = new Headers({ host: "localhost:3000" });
  const env = {
    NODE_ENV: "production",
    VERCEL: "1",
    PEARL_API_DOCS_EMAILS: " a@example.com , B@example.com ",
    PEARL_API_DOCS_LOCAL: "1",
  };
  const user = { email: "B@example.com", emailVerified: true };
  const allowed = account => canReadApiDocs(headers, env, async () => account);
  assert.equal(await allowed(null), false);
  assert.equal(await allowed({ ...user, emailVerified: false }), false);
  assert.equal(await allowed({ ...user, isAnonymous: true }), false);
  assert.equal(await allowed({ ...user, email: "c@example.com" }), false);
  assert.equal(await allowed(user), true);
  assert.equal(await canReadApiDocs(headers, env, async () => { throw new Error("session unavailable"); }), false);
  assert.equal(await canReadApiDocs(headers, { ...env, PEARL_API_DOCS_EMAILS: "" }, async () => user), false);
});

test("the local docs opt-in is limited to loopback in non-hosted development", async () => {
  const env = { NODE_ENV: "development", PEARL_API_DOCS_LOCAL: "1" };
  const noUser = async () => null;
  const loopback = new Headers({ host: "127.0.0.1:3038" });
  assert.equal(await canReadApiDocs(loopback, env, noUser), true);
  assert.equal(await canReadApiDocs(loopback, { ...env, VERCEL: "1" }, noUser), false);
  assert.equal(await canReadApiDocs(loopback, { NODE_ENV: "development" }, noUser), false);
  assert.equal(await canReadApiDocs(new Headers({ host: "localhost.example.com" }), env, noUser), false);
});
