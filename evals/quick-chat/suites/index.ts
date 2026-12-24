import type { QuickEvalScenario } from "../types.ts";
import { loadExternalQuickScenarios } from "../external-pack.ts";
import { DEMO_PROFILE_QUICK_SCENARIOS } from "../demo-profile-scenarios.ts";

const configuredPackDirectory = process.env.PEARL_BENCHMARKS_DIR?.trim() || null;
const defaultPackDirectories = [
  "../pearl-benchmarks",
  "../../pearl-benchmarks",
  "../../../pearl-benchmarks",
];

async function loadCatalog(): Promise<readonly QuickEvalScenario[]> {
  const candidates = configuredPackDirectory
    ? [configuredPackDirectory]
    : defaultPackDirectories;
  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      return await loadExternalQuickScenarios(candidate);
    } catch (error) {
      lastError = error;
    }
  }
  if (process.env.PEARL_QUIET_QUICK_CATALOG !== "1") {
    const message = lastError instanceof Error ? lastError.message : String(lastError);
    console.warn(
      `[quick-chat] No private benchmark pack loaded from ${candidates.join(", ")}. ` +
        `Set PEARL_BENCHMARKS_DIR or pass --pack to run quick evals. (${message})`,
    );
  }
  return [];
}

export const ALL_QUICK_SCENARIOS: readonly QuickEvalScenario[] = [
  ...(await loadCatalog()),
  ...DEMO_PROFILE_QUICK_SCENARIOS,
];
export const QUICK_SUITES = [...new Set(ALL_QUICK_SCENARIOS.map((scenario) => scenario.suite))].sort();

export function filterQuickScenarios(
  scenarios: readonly QuickEvalScenario[],
  filters: {
    readonly suites?: readonly string[];
    readonly tags?: readonly string[];
    readonly ids?: readonly string[];
  },
): QuickEvalScenario[] {
  return scenarios.filter((scenario) => {
    if (filters.suites && filters.suites.length > 0) {
      if (!filters.suites.includes(scenario.suite)) return false;
    }
    if (filters.tags && filters.tags.length > 0) {
      const hasTag = filters.tags.some((t) => scenario.tags.includes(t));
      if (!hasTag) return false;
    }
    if (filters.ids && filters.ids.length > 0) {
      const matched = filters.ids.some(
        (id) => scenario.id === id || scenario.id.endsWith(`/${id}`),
      );
      if (!matched) return false;
    }
    return true;
  });
}
