import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import type { QuickEvalScenario } from "./types.ts";

type ExternalQuickPack = {
  readonly scenarios?: readonly QuickEvalScenario[];
  readonly default?: {
    readonly scenarios?: readonly QuickEvalScenario[];
  };
};

export async function loadExternalQuickScenarios(
  packDirectory: string | null,
): Promise<QuickEvalScenario[]> {
  if (!packDirectory) return [];

  const resolved = path.resolve(packDirectory);
  const candidates = [
    path.join(resolved, "suites", "quick-chat", "pack.ts"),
    path.join(resolved, "suites", "quick-chat", "pack.js"),
    path.join(resolved, "pack.ts"),
    path.join(resolved, "pack.js"),
  ];
  const entry = candidates.find(existsSync);
  if (!entry) {
    throw new Error(
      `External benchmark pack has no quick-chat entry. Expected ${candidates.join(" or ")}`,
    );
  }

  const loaded = (await import(pathToFileURL(entry).href)) as ExternalQuickPack;
  const scenarios = loaded.scenarios ?? loaded.default?.scenarios;
  if (!Array.isArray(scenarios)) {
    throw new Error(`External benchmark pack ${entry} does not export scenarios`);
  }

  const ids = new Set<string>();
  for (const scenario of scenarios) {
    if (!scenario?.id || !scenario.suite || !Array.isArray(scenario.turns)) {
      throw new Error(`Invalid external benchmark scenario in ${entry}`);
    }
    if (ids.has(scenario.id)) {
      throw new Error(`Duplicate external benchmark scenario id: ${scenario.id}`);
    }
    ids.add(scenario.id);
  }
  return [...scenarios];
}
