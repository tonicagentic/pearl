/**
 * Multi-model benchmark matrix runner for the quick-chat personal assistant.
 *
 * Usage:
 *   node --import ./scripts/register-at-alias.mjs --experimental-strip-types \
 *     --env-file-if-exists=.env.local evals/quick-chat/benchmark.ts \
 *     [--models inkling-2-mini,muse-spark-open,glm-5.3-flash] \
 *     [--sample-user indie-founder] [--suite-samples] \
 *     [--suite escalation,tool-routing] [--tag smoke] \
 *     [--runs 1] [--concurrency 4] [--no-judge] [--no-save]
 */

import { PEARL_QUICK_MODEL } from "@/agent/model-router";
import { resolveClientModelKey } from "@/agent/model-selection";

import {
  makeQuickRunId,
  writeBenchmarkOnlyArtifact,
  writeQuickEvalRunArtifacts,
} from "./artifacts.ts";
import { QUICK_SAMPLE_USER_KEYS } from "./fixtures/sample-users.ts";
import { loadExternalQuickScenarios } from "./external-pack.ts";
import { resolveJudgeModel, runQuickSuite } from "./harness.ts";
import { summarizeModelBenchmark } from "./metrics.ts";
import { ALL_QUICK_SCENARIOS, filterQuickScenarios } from "./suites/index.ts";
import type {
  QuickBenchmarkArtifact,
  QuickBenchmarkModelSummary,
} from "./types.ts";

const DEFAULT_BENCHMARK_MODELS = [
  "inkling-2-mini",
  "muse-spark-open",
  "glm-5.3-flash",
  "gemini-4-argon",
];

function parseArgs(argv: string[]) {
  const out = {
    models: [] as string[],
    sampleUser: null as string | null,
    useSuiteSamples: false,
    suites: [] as string[],
    tags: [] as string[],
    ids: [] as string[],
    runs: 1,
    concurrency: 2,
    skipJudge: false,
    save: true,
    pack: null as string | null,
    outDir: null as string | null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--models" && argv[i + 1]) {
      out.models.push(...argv[++i]!.split(",").map((s) => s.trim()).filter(Boolean));
    } else if (arg.startsWith("--models=")) {
      out.models.push(
        ...arg.slice("--models=".length).split(",").map((s) => s.trim()).filter(Boolean),
      );
    } else if (arg === "--suite" && argv[i + 1]) {
      out.suites.push(...argv[++i]!.split(",").map((s) => s.trim()).filter(Boolean));
    } else if (arg.startsWith("--suite=")) {
      out.suites.push(
        ...arg.slice("--suite=".length).split(",").map((s) => s.trim()).filter(Boolean),
      );
    } else if (arg === "--sample-user" && argv[i + 1]) {
      out.sampleUser = argv[++i]!.trim();
    } else if (arg.startsWith("--sample-user=")) {
      out.sampleUser = arg.slice("--sample-user=".length).trim();
    } else if (arg === "--suite-samples") {
      out.useSuiteSamples = true;
    } else if (arg === "--no-suite-samples") {
      out.useSuiteSamples = false;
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
    } else if (arg === "--runs" && argv[i + 1]) {
      out.runs = Math.max(1, Number(argv[++i]) || 1);
    } else if (arg.startsWith("--runs=")) {
      out.runs = Math.max(1, Number(arg.slice("--runs=".length)) || 1);
    } else if (arg === "--concurrency" && argv[i + 1]) {
      out.concurrency = Math.max(1, Number(argv[++i]) || 4);
    } else if (arg.startsWith("--concurrency=")) {
      out.concurrency = Math.max(1, Number(arg.slice("--concurrency=".length)) || 4);
    } else if (arg === "--no-judge") {
      out.skipJudge = true;
    } else if (arg === "--no-save") {
      out.save = false;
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
  if (out.models.length === 0) {
    out.models = [...DEFAULT_BENCHMARK_MODELS];
  }
  return out;
}

function fmtPct(v: number | null): string {
  return v === null ? "—" : `${Math.round(v * 100)}%`;
}

function fmtMs(v: number | null): string {
  return v === null ? "—" : `${Math.round(v)}ms`;
}

function fmtUsd(v: number): string {
  return `$${v.toFixed(3)}`;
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

const benchId = makeQuickRunId("quick-bench");
const createdAt = new Date().toISOString();
const modelSummaries: QuickBenchmarkModelSummary[] = [];

console.log(
  `Benchmarking ${args.models.length} model(s) on ${selected.length} scenario(s) × ${args.runs} run(s) [sampleUser=${args.sampleUser ?? (args.useSuiteSamples ? "suite-defaults" : "none")}, judge=${args.skipJudge ? "off" : "on"}]`,
);

for (const rawModelKey of args.models) {
  const pinned = resolveClientModelKey(rawModelKey);
  const modelId =
    rawModelKey === "auto"
      ? PEARL_QUICK_MODEL
      : pinned?.model ?? rawModelKey;
  const runId = `${benchId}-${rawModelKey.replace(/[^a-z0-9._-]+/gi, "_")}`;
  const startedAt = new Date().toISOString();

  console.log(`\n=== Model: ${rawModelKey} (${modelId}) ===`);
  const results = await runQuickSuite({
    scenarios: selected,
    modelKey: pinned ? pinned.key : rawModelKey === "auto" ? null : null,
    modelIdOverride:
      pinned || rawModelKey === "auto" ? null : rawModelKey,
    sampleUser: args.sampleUser,
    useSuiteSampleUsers: args.useSuiteSamples,
    runs: args.runs,
    concurrency: args.concurrency,
    skipJudge: args.skipJudge,
    onResult: (res, completed, total) => {
      const icon =
        res.verdict === "passed"
          ? "PASS"
          : res.verdict === "scored"
            ? "SCOR"
            : res.verdict === "errored"
              ? "ERR "
              : "FAIL";
      const lastTurn = res.turns[res.turns.length - 1];
      const ttft =
        lastTurn?.timing.ttftFirstSignalMs != null
          ? `${Math.round(lastTurn.timing.ttftFirstSignalMs)}ms`
          : "—";
      console.log(`  [${completed}/${total}] ${icon} ${res.id} (${ttft})`);
    },
  });
  const completedAt = new Date().toISOString();

  if (args.save) {
    writeQuickEvalRunArtifacts({
      runId,
      startedAt,
      completedAt,
      results,
    });
  }

  modelSummaries.push(
    summarizeModelBenchmark({
      modelKey: rawModelKey,
      modelId,
      runId,
      runsPerScenario: args.runs,
      results,
    }),
  );
}

const artifact: QuickBenchmarkArtifact = {
  kind: "quick-model-matrix",
  id: benchId,
  createdAt,
  suiteFilter: args.suites.length > 0 ? args.suites.join(",") : null,
  tagFilter: args.tags.length > 0 ? args.tags.join(",") : null,
  judgeModel: args.skipJudge ? null : resolveJudgeModel(""),
  models: modelSummaries,
};

if (args.save) {
  const dir = writeBenchmarkOnlyArtifact(artifact);
  console.log(`\nSaved benchmark matrix: ${dir}/benchmark.json`);
}

console.log("\n=== Quick-Chat Model Benchmark Scorecard ===");
const header = [
  "Model".padEnd(20),
  "Pass".padStart(7),
  "Gate%".padStart(6),
  "Judge%".padStart(7),
  "EscF1".padStart(6),
  "Tool%".padStart(6),
  "ChatTool".padStart(9),
  "TTFT p50/p90".padStart(15),
  "Total p50".padStart(10),
  "$/1k turns".padStart(11),
  "Err%".padStart(5),
].join("  ");
console.log(header);
console.log("-".repeat(header.length));

  for (const m of modelSummaries) {
    const passStr = `${m.passed + m.scored}/${m.totalRuns}`;
    const ttftStr = `${fmtMs(m.ttftFirstSignalP50Ms)}/${fmtMs(m.ttftFirstSignalP90Ms)}`;
    console.log(
      [
        m.modelKey.slice(0, 20).padEnd(20),
        passStr.padStart(7),
        fmtPct(m.gatePassRate).padStart(6),
        fmtPct(m.judgePassRate).padStart(7),
        fmtPct(m.escalationF1).padStart(6),
        fmtPct(m.toolAccuracy).padStart(6),
        fmtPct(m.falseToolRateOnChat).padStart(9),
        ttftStr.padStart(15),
        fmtMs(m.totalMsP50).padStart(10),
        fmtUsd(m.costPer1kTurnsUsd).padStart(11),
        fmtPct(m.errorRate).padStart(5),
      ].join("  "),
    );
  }

  const suiteNames = [
    ...new Set(
      modelSummaries.flatMap((m) => Object.keys(m.suiteBreakdown ?? {})),
    ),
  ].sort();
  if (suiteNames.length > 1) {
    console.log("\n=== Per-Suite Pass Breakdown ===");
    const suiteHeader = [
      "Model".padEnd(20),
      ...suiteNames.map((s) => s.slice(0, 14).padStart(15)),
    ].join(" ");
    console.log(suiteHeader);
    console.log("-".repeat(suiteHeader.length));
    for (const m of modelSummaries) {
      console.log(
        [
          m.modelKey.slice(0, 20).padEnd(20),
          ...suiteNames.map((s) => {
            const b = m.suiteBreakdown?.[s];
            return (b ? `${b.passed}/${b.total}` : "—").padStart(15);
          }),
        ].join(" "),
      );
    }
  }
