#!/usr/bin/env node
// Copy the installed pdf-inspector native bindings into a real project
// directory so Next can trace a regular file into the attachments function.
// pnpm's node_modules/@firecrawl/* entries are symlinks, and leftover store
// versions must not win over the package that is actually installed.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const destDir = join(root, "native-bindings");
const firecrawlDir = join(root, "node_modules", "@firecrawl");
const wrapperPath = join(firecrawlDir, "pdf-inspector");

rmSync(destDir, { recursive: true, force: true });
mkdirSync(destDir, { recursive: true });

const copied = [];
const wrapperDir = existsSync(wrapperPath) ? realpathSync(wrapperPath) : null;

if (existsSync(firecrawlDir)) {
  for (const pkg of readdirSync(firecrawlDir)) {
    if (!pkg.startsWith("pdf-inspector-")) continue;
    const pkgDir = realpathSync(join(firecrawlDir, pkg));
    for (const file of readdirSync(pkgDir)) {
      if (!file.endsWith(".node")) continue;
      const source = join(pkgDir, file);
      copyFileSync(source, join(destDir, file));
      // The napi loader looks for this filename beside its own index.js.
      if (wrapperDir) copyFileSync(source, join(wrapperDir, file));
      copied.push(file);
    }
  }
}

if (copied.length === 0) {
  throw new Error("No pdf-inspector native binding was available to copy.");
}

console.log(`Copied pdf-inspector native bindings: ${copied.join(", ")}`);
