/**
 * CLI runner for quick-chat Tier 1 behavioral evals.
 *
 * Usage:
 *   node --import ./scripts/register-at-alias.mjs --experimental-strip-types \
 *     --env-file-if-exists=.env.local evals/quick-chat/run.ts \
 *     [--suite escalation,tool-routing] [--tag smoke] [--id ...] \
 *     [--model auto|inkling-2-mini|muse-spark-open|...] [--runs 1] \
 *     [--sample-user indie-founder] [--suite-samples] \
 *     [--concurrency 4] [--strict] [--no-judge] [--no-save]
 */

import { DEFAULT_CLIENT_MODEL_KEY } from "@/agent/model-selection";
import {
  makeQuickRunId,
  writeQuickEvalRunArtifacts,
} from "./artifacts.ts";
import { QUICK_SAMPLE_USER_KEYS } from "./fixtures/sample-users.ts";
import { loadExternalQuickScenarios } from "./external-pack.ts";
import { runQuickSuite } from "./harness.ts";
import { ALL_QUICK_SCENARIOS, filterQuickScenarios } from "./suites/index.ts";

function parseArgs(argv: string[]) {
  const out = {
    suites: [] as string[],
    tags: [] as string[],
    ids: [] as string[],
    model: null as string | null,
    sampleUser: null as string | null,
    useSuiteSamples: false,
    runs: 1,
    concurrency: 2,
    strict: false,
    skipJudge: false,
    save: true,
    verbose: false,
    pack: null as string | null,
    outDir: null as string | null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--suite" && argv[i + 1]) {
      out.suites.push(...argv[++i]!.split(",").map((s) => s.trim()).filter(Boolean));
    } else if (arg.startsWith("--suite=")) {
      out.suites.push(
        ...arg.slice("--suite=".length).split(",").map((s) => s.trim()).filter(Boolean),
      );
    } else if (arg === "--tag" && argv[i + 1]) {
      out.tags.push(...argv[++i]!.split(",").map((s) => s.trim()).filter(Boolean));
    } else if (arg.startsWith("--tag=")) {
      out.tags.push(
        ...arg.slice("--tag=".length).split(",").map((s) => s.trim()).filter(Boolean),
      );
    } else if (arg === "--id" && argv[i + 1]) {
      out.ids.push(...argv[++i]!.split(",").map((s) => s.trim()).filter(Boolean));
    } else if (arg.startsWith("--id=")) {
      out.ids.push(
        ...arg.slice("--id=".length).split(",").map((s) => s.trim()).filter(Boolean),
      );
    } else if (arg === "--model" && argv[i + 1]) {
      out.model = argv[++i]!.trim();
    } else if (arg.startsWith("--model=")) {
      out.model = arg.slice("--model=".length).trim();
    } else if (arg === "--sample-user" && argv[i + 1]) {
      out.sampleUser = argv[++i]!.trim();
    } else if (arg.startsWith("--sample-user=")) {
      out.sampleUser = arg.slice("--sample-user=".length).trim();
    } else if (arg === "--suite-samples") {
      out.useSuiteSamples = true;
    } else if (arg === "--runs" && argv[i + 1]) {
      out.runs = Math.max(1, Number(argv[++i]) || 1);
    } else if (arg.startsWith("--runs=")) {
      out.runs = Math.max(1, Number(arg.slice("--runs=".length)) || 1);
    } else if (arg === "--concurrency" && argv[i + 1]) {
      out.concurrency = Math.max(1, Number(argv[++i]) || 4);
    } else if (arg.startsWith("--concurrency=")) {
      out.concurrency = Math.max(1, Number(arg.slice("--concurrency=".length)) || 4);
    } else if (arg === "--strict") {
      out.strict = true;
    } else if (arg === "--no-judge") {
      out.skipJudge = true;
    } else if (arg === "--no-save") {
      out.save = false;
    } else if (arg === "--verbose" || arg === "-v") {
      out.verbose = true;
    } else if (arg === "--pack" && argv[i + 1]) {
      out.pack = argv[++i]!.trim();
    } else if (arg.startsWith("--pack=")) {
      out.pack = arg.slice("--pack=".length).trim();
    } else if (arg === "--out-dir" && argv[i + 1]) {
      out.outDir = argv[++i]!.trim();
    } else if (arg.startsWith("--out-dir=")) {
      out.outDir = arg.slice("--out-dir=".length).trim();
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.outDir) process.env.QUICK_EVAL_OUT_DIR = args.outDir;
const externalScenarios = args.pack ? await loadExternalQuickScenarios(args.pack) : [];
const availableById = new Map<string, (typeof ALL_QUICK_SCENARIOS)[number]>();
for (const scenario of [...ALL_QUICK_SCENARIOS, ...externalScenarios]) {
  availableById.set(scenario.id, scenario);
}
const available = [...availableById.values()];
const selected = filterQuickScenarios(available, {
  suites: args.suites,
  tags: args.tags,
  ids: args.ids,
});

if (selected.length === 0) {
  console.error("No quick-chat eval scenarios matched the given filters.");
  process.exit(1);
}
if (
  args.sampleUser &&
  !QUICK_SAMPLE_USER_KEYS.includes(args.sampleUser as (typeof QUICK_SAMPLE_USER_KEYS)[number])
) {
  console.error(
    `Unknown --sample-user "${args.sampleUser}". Valid values: ${QUICK_SAMPLE_USER_KEYS.join(", ")}`,
  );
  process.exit(1);
}

const startedAt = new Date().toISOString();
const runId = makeQuickRunId(
  args.model && args.model !== DEFAULT_CLIENT_MODEL_KEY
    ? `quick-${args.model}`
    : "quick",
);

console.log(
  `Running ${selected.length} quick-chat eval(s) × ${args.runs} run(s) [model=${args.model ?? DEFAULT_CLIENT_MODEL_KEY}, sampleUser=${args.sampleUser ?? (args.useSuiteSamples ? "suite-defaults" : "none")}, concurrency=${args.concurrency}, judge=${args.skipJudge ? "off" : "on"}, strict=${args.strict}]`,
);

const results = await runQuickSuite({
  scenarios: selected,
  modelKey: args.model,
  sampleUser: args.sampleUser,
  useSuiteSampleUsers: args.useSuiteSamples,
  runs: args.runs,
  concurrency: args.concurrency,
  skipJudge: args.skipJudge,
  strict: args.strict,
  onResult: (res, completed, total) => {
    const icon =
      res.verdict === "passed"
        ? "PASS"
        : res.verdict === "scored"
          ? "SCORED"
          : res.verdict === "errored"
            ? "ERR"
            : "FAIL";
    const lastTurn = res.turns[res.turns.length - 1];
    const ttft =
      lastTurn?.timing.ttftFirstSignalMs != null
        ? `${Math.round(lastTurn.timing.ttftFirstSignalMs)}ms`
        : "—";
    const failedAssertions = res.assertions.filter((a) => !a.passed);
    console.log(
      `[${completed}/${total}] ${icon.padEnd(6)} ${res.id}${res.runIndex > 0 ? `#${res.runIndex + 1}` : ""} (${ttft})`,
    );
    if (args.verbose || res.verdict !== "passed") {
      for (const a of failedAssertions) {
        console.log(
          `    - (${a.severity}) ${a.name}: ${a.message ?? `score=${a.score}`}`,
        );
      }
    }
  },
});

const completedAt = new Date().toISOString();

if (args.save) {
  const dir = writeQuickEvalRunArtifacts({
    runId,
    startedAt,
    completedAt,
    results,
    judgeEnabled: !args.skipJudge,
    strict: args.strict,
    filters: {
      suites: args.suites,
      tags: args.tags,
      ids: args.ids,
    },
  });
  console.log(`\nSaved artifacts: ${dir}`);
}

const passed = results.filter((r) => r.verdict === "passed").length;
const scored = results.filter((r) => r.verdict === "scored").length;
const failed = results.filter((r) => r.verdict === "failed").length;
const errored = results.filter((r) => r.verdict === "errored").length;
const totalCost = results.reduce((acc, r) => acc + r.totalCostUsd, 0);

console.log(
  `\nSummary: ${passed} passed, ${scored} scored, ${failed} failed, ${errored} errored (total=${results.length}, cost=$${totalCost.toFixed(5)})`,
);

if (failed > 0 || errored > 0) {
  process.exitCode = 1;
}
