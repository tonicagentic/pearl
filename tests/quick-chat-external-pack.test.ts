import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { loadExternalQuickScenarios } from "../evals/quick-chat/external-pack.ts";

test("loads and validates an external quick-chat benchmark pack", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pearl-quick-pack-"));
  const packDir = path.join(root, "suites", "quick-chat");
  await mkdir(packDir, { recursive: true });
  await writeFile(
    path.join(root, "package.json"),
    JSON.stringify({ type: "module" }),
  );
  await writeFile(
    path.join(packDir, "pack.js"),
    `export const scenarios = [{
      id: "private/example/multi-turn",
      suite: "example",
      description: "external fixture",
      tags: ["smoke"],
      turns: [{ user: "hello" }, { user: "continue" }]
    }];`,
  );

  const scenarios = await loadExternalQuickScenarios(root);
  assert.equal(scenarios.length, 1);
  assert.equal(scenarios[0]?.id, "private/example/multi-turn");
});

test("returns no scenarios when no external pack is configured", async () => {
  assert.deepEqual(await loadExternalQuickScenarios(null), []);
});
