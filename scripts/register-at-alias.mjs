/**
 * Node loader so scripts can import `@/…` the same way Next does.
 * Usage: node --import ./scripts/register-at-alias.mjs …
 */
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

register(
  `data:text/javascript,${encodeURIComponent(`
    import { existsSync, statSync } from "node:fs";
    import { dirname, resolve as pathResolve } from "node:path";
    import { fileURLToPath, pathToFileURL } from "node:url";
    const root = ${JSON.stringify(root)};
    function resolveFile(base) {
      if (existsSync(base) && statSync(base).isFile()) return base;
      for (const ext of [".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.js"]) {
        if (existsSync(base + ext) && statSync(base + ext).isFile()) {
          return base + ext;
        }
      }
      return null;
    }
    export async function resolve(specifier, context, nextResolve) {
      if (specifier.startsWith("@/")) {
        const hit = resolveFile(root + "/" + specifier.slice(2));
        if (hit) return nextResolve(pathToFileURL(hit).href, context);
      }
      try {
        return await nextResolve(specifier, context);
      } catch (err) {
        if (
          (specifier.startsWith("./") || specifier.startsWith("../")) &&
          context.parentURL?.startsWith("file://")
        ) {
          const parentDir = dirname(fileURLToPath(context.parentURL));
          const hit = resolveFile(pathResolve(parentDir, specifier));
          if (hit) return nextResolve(pathToFileURL(hit).href, context);
        }
        throw err;
      }
    }
  `)}`,
  pathToFileURL("./"),
);
