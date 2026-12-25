import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "@babel/parser";

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE"];
const httpMethods = new Set(HTTP_METHODS);
const delegated = new Map([
  ["/api/auth/[...all]", ["GET", "POST"]],
  ["/api/automations/[[...path]]", ["GET", "POST", "PATCH", "DELETE"]],
]);
const docsRoutes = new Set([
  "app/docs/api/openapi.json/route.ts",
  "app/docs/api/search/route.ts",
]);

function bindingNames(node) {
  switch (node?.type) {
    case "Identifier": return [node.name];
    case "ObjectPattern": return node.properties.flatMap(p => bindingNames(p.value ?? p.argument));
    case "ArrayPattern": return node.elements.flatMap(bindingNames);
    case "AssignmentPattern": return bindingNames(node.left);
    case "RestElement": return bindingNames(node.argument);
    default: return [];
  }
}

export function exportedMethods(source, file) {
  const { program } = parse(source, {
    sourceType: "module",
    plugins: ["typescript", ...(file.endsWith("x") ? ["jsx"] : [])],
  });
  const names = new Set();
  for (const node of program.body) {
    if (node.type === "ExportAllDeclaration" && node.exportKind !== "type") {
      throw new Error(`${file}: use explicit route exports so HTTP methods can be audited.`);
    }
    if (node.type !== "ExportNamedDeclaration" || node.exportKind === "type") continue;
    for (const item of node.specifiers) {
      if (item.exportKind !== "type") names.add(item.exported.name ?? item.exported.value);
    }
    if (node.declaration?.type === "FunctionDeclaration") names.add(node.declaration.id?.name);
    if (node.declaration?.type === "VariableDeclaration") {
      for (const decl of node.declaration.declarations) {
        for (const name of bindingNames(decl.id)) names.add(name);
      }
    }
  }
  return HTTP_METHODS.filter(method => names.has(method));
}

export function nextRoutePath(file) {
  return "/" + file.split("/").slice(1, -1)
    .filter(segment => !/^\([^)]*\)$/.test(segment) && !segment.startsWith("@"))
    .map(segment => segment.replace(/^\[([^\[.\]]+)\]$/, "{$1}"))
    .join("/");
}

export function normalizeProviderPath(path) {
  return path.replace(/:([a-zA-Z_][\w-]*)(?=\/|$)/g, "{$1}");
}

export async function collectInventory(root, authApi) {
  const [appFiles, channelFiles] = await Promise.all([
    readdir(join(root, "app"), { recursive: true, withFileTypes: true }),
    readdir(join(root, "agent/channels"), { withFileTypes: true }),
  ]);
  const files = [...appFiles, ...channelFiles]
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name).slice(root.length + 1).replaceAll("\\", "/"))
    .sort();
  const entries = new Map();
  const wrappers = [];
  const keyOf = (method, path) => `${method} ${path}`;
  const add = (method, path, source, owner) => {
    if (!httpMethods.has(method) || !path.startsWith("/") || /[\[\]*?]/.test(path) || /(^|\/):/.test(path)) {
      throw new Error(`Unsupported API route in ${source}: ${method} ${path}`);
    }
    const key = keyOf(method, path);
    if (entries.has(key)) throw new Error(`Duplicate API route: ${key} (${source} and ${entries.get(key).source})`);
    entries.set(key, { method, path, source, owner });
  };
  for (const file of files.filter(file => /^app\/(?:.*\/)?route\.[cm]?[jt]sx?$/.test(file))) {
    // The docs artifact and its local search are not product API operations.
    if (docsRoutes.has(file)) continue;
    const methods = exportedMethods(await readFile(join(root, file), "utf8"), file);
    if (!methods.length) throw new Error(`${file}: no HTTP handler exports found.`);
    const path = nextRoutePath(file);
    if (delegated.has(path)) {
      if (methods.join() !== delegated.get(path).join()) {
        throw new Error(`${file}: catch-all methods changed; review its delegated route inventory.`);
      }
      wrappers.push({ path, methods, source: file });
      continue;
    }
    for (const method of methods) add(method, path, file, "pearl");
  }
  const authWrapper = wrappers.find(wrapper => wrapper.path === "/api/auth/[...all]");
  const automationWrapper = wrappers.find(wrapper => wrapper.path === "/api/automations/[[...path]]");
  if (!authWrapper || !automationWrapper) throw new Error("Missing auth or automation delegation route.");
  for (const operation of Object.values(authApi)) {
    if (!operation.path || operation.options?.metadata?.SERVER_ONLY === true) continue;
    const method = operation.options?.method;
    if (method == null) throw new Error(`Better Auth endpoint ${operation.path} has no declared method.`);
    const methods = method === "*" ? authWrapper.methods : [method].flat();
    for (const declared of methods) {
      if (!authWrapper.methods.includes(declared)) continue;
      add(declared, "/api/auth" + normalizeProviderPath(operation.path), authWrapper.source, "better-auth");
    }
  }
  for (const file of files.filter(file => /^agent\/channels\/[^/]+\.[cm]?[jt]s$/.test(file))) {
    // Import registration objects only. Their request handlers are never called.
    const channel = (await import(pathToFileURL(join(root, file)).href)).default;
    if (!Array.isArray(channel?.routes)) throw new Error(`${file}: channel route metadata not found.`);
    for (const route of channel.routes) {
      const path = normalizeProviderPath(route.path);
      if (path === "/api/automations" || path.startsWith("/api/automations/")) {
        if (!automationWrapper.methods.includes(route.method)) {
          throw new Error(`Automation proxy does not export ${route.method} for ${path}.`);
        }
      }
      add(route.method, path, file, "eve");
    }
  }
  return { entries: [...entries.values()].sort((a, b) => a.path.localeCompare(b.path, "en") || a.method.localeCompare(b.method, "en")), wrappers };
}
