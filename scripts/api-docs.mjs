import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import SwaggerParser from "@apidevtools/swagger-parser";
import { betterAuth } from "better-auth";
import { openAPI } from "better-auth/plugins";
import { auth } from "../lib/auth.ts";
import { checkCompatibility } from "./api-docs-compat.mjs";
import { generatePearlContracts } from "./api-docs-contracts.mjs";
import { collectInventory, HTTP_METHODS } from "./api-docs-inventory.mjs";

const root = resolve(import.meta.dirname, "..");
const baselinePath = "docs/api/legacy.json";
const outputPath = "lib/api-docs/openapi.generated.json";
const baselineFile = resolve(root, baselinePath);
const outputFile = resolve(root, outputPath);
const keyOf = (method, path) => `${method.toUpperCase()} ${path}`;

function operationMap(paths) {
  const operations = new Map();
  for (const [path, methods] of Object.entries(paths)) {
    for (const method of HTTP_METHODS) {
      const operation = methods[method.toLowerCase()];
      if (operation) operations.set(keyOf(method, path), operation);
    }
  }
  return operations;
}

export function checkCoverage(entries, pearl, vendor, baseline) {
  const inventory = new Set(entries.map(({ method, path }) => keyOf(method, path)));
  const legacy = new Set(baseline);
  const errors = [];
  if (legacy.size !== baseline.length) errors.push("Duplicate inventory-only baseline entries.");
  for (const [name, keys] of [["Pearl contract", pearl.keys()], ["inventory-only baseline", legacy]]) {
    for (const key of keys) {
      if (!inventory.has(key)) errors.push(`Stale ${name}: ${key}`);
    }
  }
  for (const { method, path, source, owner } of entries) {
    const key = keyOf(method, path);
    const hasPearl = pearl.has(key);
    const hasVendor = owner === "better-auth" && vendor.has(key);
    if (!hasPearl && !hasVendor && !legacy.has(key)) errors.push(`Missing API contract: ${key} (${source})`);
    if ((hasPearl || hasVendor) && legacy.has(key)) errors.push(`Remove documented operation from inventory-only baseline: ${key}`);
  }
  if (errors.length) throw new Error(errors.join("\n"));
}

export function checkBaselineGrowth(baseline, previous) {
  const existing = new Set(previous);
  const added = baseline.filter(key => !existing.has(key));
  if (added.length) {
    throw new Error(`New inventory-only exceptions are not allowed:\n${added.join("\n")}`);
  }
}

function priorFiles(base) {
  // The committed OpenAPI document already exceeds execFileSync's 1 MiB default.
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  const revision = git("rev-parse", "--verify", "--end-of-options", `${base}^{commit}`).trim();
  const files = new Set(git("ls-tree", "--name-only", revision, "--", baselinePath, outputPath).trim().split("\n"));
  const read = path => files.has(path) ? JSON.parse(git("show", `${revision}:${path}`)) : null;
  return { baseline: read(baselinePath), spec: read(outputPath) };
}

async function buildSpec(baseline) {
  const { entries } = await collectInventory(root, auth.api);
  const contracts = generatePearlContracts();
  const pearl = operationMap(contracts.paths);
  // This throwaway instance generates schemas offline; its reference and schema
  // endpoints are never mounted in Pearl. The inventory uses the live config.
  const authWithDocs = betterAuth({
    ...auth.options,
    plugins: [...(auth.options.plugins ?? []), openAPI({ disableDefaultReference: true })],
  });
  const authSpec = await authWithDocs.api.generateOpenAPISchema();
  // Better Auth 1.7.1 places this one JSON Schema keyword on the
  // media-type object. Keep the vendor schema, but fix its location.
  const anonymousDeletionError = authSpec.paths["/delete-anonymous-user"]?.post?.responses?.[400]?.content?.["application/json"];
  if (anonymousDeletionError?.required && anonymousDeletionError.schema) {
    anonymousDeletionError.schema.required = anonymousDeletionError.required;
    delete anonymousDeletionError.required;
  }
  const vendor = operationMap(Object.fromEntries(
    Object.entries(authSpec.paths).map(([path, value]) => [`/api/auth${path}`, value]),
  ));
  checkCoverage(entries, pearl, vendor, baseline);

  const schemas = { ...authSpec.components?.schemas };
  for (const [name, schema] of Object.entries(contracts.components?.schemas ?? {})) {
    if (Object.hasOwn(schemas, name)) throw new Error(`Duplicate OpenAPI component schema: ${name}`);
    schemas[name] = schema;
  }
  const paths = {};
  const coverage = { verified: 0, "vendor-generated": 0, "inventory-only": 0 };
  for (const { method, path, source, owner } of entries) {
    const key = keyOf(method, path);
    const verified = pearl.get(key);
    // The vendor generator applies the same authentication metadata to public
    // and authenticated routes. Don't publish that as an endpoint guarantee.
    const { security: _security, ...generated } = owner === "better-auth" ? vendor.get(key) ?? {} : {};
    const status = verified ? "verified" : Object.keys(generated).length ? "vendor-generated" : "inventory-only";
    coverage[status]++;
    const tag = owner === "better-auth" ? "Better Auth" : owner === "eve" ? "eve" :
      path.startsWith("/api/") ? path.split("/")[2] : "Other HTTP routes";
    const parameters = [...path.matchAll(/\{([^}]+)\}/g)].map(([, name]) => ({
      name, in: "path", required: true, schema: { type: "string" },
    }));
    (paths[path] ??= {})[method.toLowerCase()] = {
      tags: [`${tag}${status === "inventory-only" ? " · inventory only" : ""}`],
      summary: `${status === "inventory-only" ? "[Inventory only] " : ""}${method} ${path}`,
      ...(status === "inventory-only" ? {
        description: "Route is deployed or registered, but its request, response and authentication contract has not been documented.",
        ...(parameters.length && { parameters }),
        responses: { default: { description: "Responses not yet documented." } },
      } : verified ?? {
        ...generated,
        tags: [tag],
        description: [generated.description, "Generated by Better Auth; verify endpoint behavior before relying on this schema."].filter(Boolean).join("\n\n"),
      }),
      "x-pearl-coverage": status,
      "x-pearl-source": source,
    };
  }
  return {
    openapi: "3.1.1",
    info: {
      title: "Pearl API",
      version: "1",
      description: `${entries.length} authored or registered operations: ${coverage.verified} Pearl contracts, ${coverage["vendor-generated"]} Better Auth generated entries, ${coverage["inventory-only"]} inventory only.`,
    },
    servers: [{ url: "/" }],
    "x-pearl-coverage": coverage,
    paths,
    components: {
      ...contracts.components,
      schemas,
      securitySchemes: {
        ...contracts.components?.securitySchemes,
        pearlSessionCookie: { type: "apiKey", in: "cookie", name: "__Secure-better-auth.session_token", description: "Better Auth session cookie; non-HTTPS development may omit the __Secure- prefix." },
        pearlBearer: { type: "http", scheme: "bearer", description: "Better Auth session token used by native clients." },
      },
    },
  };
}

function formatSpec({ paths, components, ...metadata }) {
  // One line per path so changes to a handler don't rewrite neighboring paths.
  const pathLines = Object.entries(paths).map(([path, item]) => `    ${JSON.stringify(path)}: ${JSON.stringify(item)}`);
  return JSON.stringify(metadata, null, 2).slice(0, -2) +
    `,\n  "paths": {\n${pathLines.join(",\n")}\n  },\n  "components": ${JSON.stringify(components, null, 2).replaceAll("\n", "\n  ")}\n}\n`;
}

async function main(mode) {
  const baseline = JSON.parse(await readFile(baselineFile, "utf8"));
  const baseRef = process.env.PEARL_API_DOCS_BASE_REF;
  const previous = baseRef && !/^0+$/.test(baseRef) ? priorFiles(baseRef) : null;
  if (previous?.baseline) checkBaselineGrowth(baseline, previous.baseline);
  const spec = await buildSpec(baseline);
  await SwaggerParser.validate(structuredClone(spec), { resolve: { external: false } });
  checkCompatibility(previous?.spec, spec);
  const output = formatSpec(spec);
  if (mode === "--write") await writeFile(outputFile, output);
  else if (await readFile(outputFile, "utf8") !== output) {
    throw new Error("OpenAPI artifact is out of date. Run pnpm api:docs:generate and commit the result.");
  }
  console.log(spec.info.description);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await main(process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
