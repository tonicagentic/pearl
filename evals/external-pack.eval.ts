import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { EveEvalDefinition } from "eve/evals";

const directory =
  process.env.PEARL_EVE_BENCHMARK_PACK?.trim() ||
  process.env.PEARL_BENCHMARKS_DIR?.trim();

let evaluations: EveEvalDefinition[] = [];
if (directory) {
  const entry = path.join(path.resolve(directory), "suites", "eve", "pack.ts");
  if (!existsSync(entry)) {
    throw new Error(`External eve benchmark pack entry does not exist: ${entry}`);
  }
  const loaded = (await import(pathToFileURL(entry).href)) as {
    readonly default?: readonly EveEvalDefinition[];
  };
  if (!Array.isArray(loaded.default)) {
    throw new Error(`External eve benchmark pack must default-export EveEval[]`);
  }
  evaluations = [...loaded.default];
}

export default evaluations;
