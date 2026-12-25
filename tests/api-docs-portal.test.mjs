import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { initAdvancedSearch } from "fumadocs-core/search/server";
import { createOpenAPIPage } from "fumadocs-openapi/ui";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import {
  buildApiNavigation,
  filterCatalogEntries,
  maxReferenceOperations,
  operationAnchor,
  referenceSearchIndex,
  scopeApiDocument,
} from "../lib/api-docs/portal.ts";

const basePath = "/docs/api/reference";
const spec = JSON.parse(await readFile(new URL("../lib/api-docs/openapi.generated.json", import.meta.url)));
const navigation = buildApiNavigation(spec.paths, basePath);
const operationKey = ({ method, path }) => `${method} ${path}`;

function assertLocalReferencesResolve(document) {
  JSON.stringify(document, (key, ref) => {
    if (key === "$ref" && ref.startsWith("#/")) {
      const pointer = decodeURIComponent(ref.slice(2)).split("/")
        .map(token => token.replaceAll("~1", "/").replaceAll("~0", "~"));
      assert.notEqual(pointer.reduce((target, token) => target?.[token], document), undefined, ref);
    }
    return ref;
  });
}

test("the catalog indexes the whole spec and all contracts have bounded, unique reference links", () => {
  const expected = Object.entries(spec.paths).flatMap(([path, item]) =>
    Object.entries(item).map(([method, operation]) => ({
      method, path, coverage: operation["x-pearl-coverage"],
    })));
  assert.equal(navigation.entries.length, expected.length);
  const entries = new Map(navigation.entries.map(entry => [operationKey(entry), entry]));
  assert.equal(entries.size, expected.length);
  const referenceOperations = new Set();
  for (const [slug, group] of navigation.groups) {
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(group.operations.length > 0 && group.operations.length <= maxReferenceOperations, slug);
    const anchors = new Set();
    for (const operation of group.operations) {
      const key = operationKey(operation);
      const anchor = operationAnchor(operation.method, operation.path);
      assert.ok(!referenceOperations.has(key), key);
      assert.ok(!anchors.has(anchor), anchor);
      referenceOperations.add(key);
      anchors.add(anchor);
      assert.equal(entries.get(key).href, `${basePath}/${slug}#${anchor}`);
      assert.equal(group.vendor, entries.get(key).coverage === "vendor-generated");
    }
  }
  for (const item of expected) {
    const key = operationKey(item);
    assert.equal(entries.get(key).coverage, item.coverage);
    assert.equal(referenceOperations.has(key), item.coverage !== "inventory-only");
  }
  assert.deepEqual(filterCatalogEntries(navigation.entries, "GET /api/auth/get-session").map(operationKey), ["get /api/auth/get-session"]);
  assert.equal(entries.get("post /api/chats/prepare").href, `${basePath}/chat#op-post.api.chats.prepare`);
  assert.equal(entries.get("get /api/auth/get-session").href, `${basePath}/better-auth-sessions#op-get.api.auth.get-session`);
  assert.ok(entries.get("get /api/dev/evals").href.startsWith(`${basePath}/local-test#`));
  assert.ok(entries.get("post /api/billing/webhook").href.startsWith(`${basePath}/provider-callbacks#`));
  assert.ok(entries.get("get /api/chats/{id}/diagnostics").href.startsWith(`${basePath}/chat-internal#`));
});

test("MDX guides link to existing reference groups and exact operation anchors", async () => {
  const content = new URL("../app/docs/api/content/", import.meta.url);
  const groups = new Set([...navigation.groups.keys()].map(slug => `${basePath}/${slug}`));
  const operations = new Set(navigation.entries.map(({ href }) => href).filter(Boolean));
  for (const file of (await readdir(content)).filter(name => name.endsWith(".mdx"))) {
    const mdx = await readFile(new URL(file, content), "utf8");
    for (const [, href] of mdx.matchAll(/\]\((\/docs\/api\/reference\/[^)\s]+)\)/g)) {
      assert.ok((href.includes("#") ? operations : groups).has(href), `${file}: ${href}`);
    }
  }
});

test("a growing domain splits into additional pages without losing inventory-only results", () => {
  const paths = Object.fromEntries(Array.from({ length: maxReferenceOperations + 1 }, (_, index) => [
    `/api/example/${index}`, { get: { tags: ["Example"], "x-pearl-coverage": "verified" } },
  ]));
  paths["/api/example/legacy"] = { post: { tags: ["Example · inventory only"], "x-pearl-coverage": "inventory-only" } };
  const { groups, entries } = buildApiNavigation(paths, basePath);
  assert.equal(groups.get("tag-example").operations.length, maxReferenceOperations);
  assert.equal(groups.get("tag-example-2").operations.length, 1);
  const inventory = filterCatalogEntries(entries, "POST inventory only");
  assert.deepEqual(inventory.map(operationKey), ["post /api/example/legacy"]);
  assert.equal(inventory[0].href, undefined);

  paths["/api/another-domain"] = { get: { tags: ["Example 2"], "x-pearl-coverage": "verified" } };
  const withCollision = buildApiNavigation(paths, basePath).groups;
  assert.equal(withCollision.get("tag-example-2").title, "Example 2");
  assert.equal(withCollision.get("tag-example-2-page").title, "Example (2)");
});

test("every payload has only its selected methods, retains auth, and resolves generated references", () => {
  for (const group of navigation.groups.values()) {
    const document = scopeApiDocument(spec, group.operations);
    const scoped = Object.entries(document.paths).flatMap(([path, item]) => Object.keys(item).map(method => ({ method, path })));
    assert.deepEqual(scoped.map(operationKey).sort(), group.operations.map(operationKey).sort(), group.slug);
    assertLocalReferencesResolve(document);
    for (const { method, path, operation } of group.operations) {
      assert.deepEqual(document.paths[path][method].security, operation.security, operationKey({ method, path }));
      for (const requirement of operation.security ?? []) {
        for (const name of Object.keys(requirement)) {
          assert.deepEqual(document.components.securitySchemes[name], spec.components.securitySchemes[name]);
        }
      }
    }
  }
  const document = scopeApiDocument(spec, navigation.groups.get("chat").operations);
  assert.equal(document.components.schemas, undefined);
  assert.equal(document.paths["/api/auth/get-session"], undefined);
  assert.deepEqual(document.servers, spec.servers);
});

test("scoping retains path metadata, follows transitive refs, and does not add unselected paths", () => {
  const hidden = "#/paths/~1api~1hidden/get/responses/200/content/application~1json/schema";
  const input = {
    openapi: "3.1.1",
    info: { title: "Test", version: "1" },
    security: [{ session: [] }],
    paths: {
      "/api/visible/{id}": {
        parameters: [{ $ref: "#/components/parameters/Id" }],
        get: { responses: { 200: { content: { "application/json": { schema: { $ref: hidden } } } } } },
        post: { security: [{ unused: [] }] },
      },
      "/api/hidden": {
        get: { responses: { 200: { content: { "application/json": { schema: { $ref: "#/components/schemas/A" } } } } } },
      },
    },
    components: {
      parameters: { Id: { in: "path", name: "id", required: true, schema: { type: "string" } } },
      schemas: {
        A: { properties: { b: { $ref: "#/components/schemas/B" } } },
        B: { properties: { a: { $ref: "#/components/schemas/A" } } },
        Unused: { type: "string" },
      },
      securitySchemes: {
        session: { type: "http", scheme: "bearer" },
        unused: { type: "http", scheme: "basic" },
      },
    },
  };
  const document = scopeApiDocument(input, [{ method: "get", path: "/api/visible/{id}" }]);
  assert.deepEqual(Object.keys(document.paths), ["/api/visible/{id}"]);
  assert.deepEqual(Object.keys(document.paths["/api/visible/{id}"]), ["parameters", "get"]);
  assert.deepEqual(document.security, input.security);
  assert.deepEqual(Object.keys(document.components.schemas), ["A", "B"]);
  assert.deepEqual(Object.keys(document.components.securitySchemes), ["session"]);
  assertLocalReferencesResolve(document);
  assert.equal(input.paths["/api/visible/{id}"].get.responses[200].content["application/json"].schema.$ref, hidden);
});

test("Fumadocs search resolves endpoint paths and contract prose to operation anchors", async () => {
  const search = initAdvancedSearch({
    indexes: navigation.sections.flatMap(section =>
      section.groups.map(group => referenceSearchIndex(group, basePath, section.title))),
  });
  const expected = `${basePath}/chat#op-post.api.chats.prepare`;
  const pathResults = await search.search("POST /api/chats/prepare");
  assert.ok(pathResults.some(result => result.url === expected), JSON.stringify(pathResults));
  const proseResults = await search.search("Prepare a chat for an eve send");
  assert.ok(proseResults.some(result => result.url === expected), JSON.stringify(proseResults));
  const vendor = await search.search("/api/auth/get-session");
  assert.ok(vendor.some(result => result.url === `${basePath}/better-auth-sessions#op-get.api.auth.get-session`));
});

test("Fumadocs renders both vendor-generated contracts and inline Pearl references", () => {
  const Page = createOpenAPIPage({ playground: { enabled: false }, generateTypeScriptDefinitions: false });
  for (const [slug, phrase] of [["better-auth-sessions", "get-session"], ["goals-and-work", "/api/issues"]]) {
    const group = navigation.groups.get(slug);
    const operations = group.operations.map(({ method, path }) => ({ method, path }));
    const html = renderToString(createElement(Page, {
      payload: { bundled: scopeApiDocument(spec, operations) },
      operations,
      showTitle: true,
    }));
    assert.ok(html.includes(phrase), slug);
    assert.doesNotMatch(html, />Try it</);
  }
});
