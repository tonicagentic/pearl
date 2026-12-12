/**
 * Measure quick-path end-to-end latency and TTFT against a running Pearl server.
 *
 *   QUICK_TTFT_TOKEN=<bearer> node --env-file=.env.local scripts/quick-path-ttft.mjs
 *   QUICK_TTFT_COOKIE='better-auth.session_token=…' node scripts/quick-path-ttft.mjs \
 *     --models auto,muse-spark-open --arms text-short,text-chat,tool-local-db,escalate-model --save
 *
 * Env / flags:
 *   QUICK_TTFT_BASE_URL          default http://localhost:3000
 *   QUICK_TTFT_TOKEN             Authorization Bearer (preferred for mobile-style auth)
 *   QUICK_TTFT_COOKIE            Cookie header value (web session)
 *   QUICK_TTFT_RUNS              runs per arm (or --runs, default 10)
 *   QUICK_TTFT_ARMS              comma list (or --arms, default core or all via --preset full)
 *   QUICK_TTFT_MODELS            comma list of model keys (or --models, default auto)
 *   QUICK_TTFT_NETWORK_BUDGET_MS extra ms for device projection (or --network-budget-ms)
 *   QUICK_TTFT_PROFILE           lab|wifi|lte|weak (or --profile) — sets budget + feel ceilings
 *   QUICK_TTFT_GATE              all|model|lab|feel|off (or --gate, default all)
 *   --save                       write .eve/evals/quick-ttft-<ts>/benchmark.json for /dev/evals
 *
 * Exit 1 when gated arms fail their SLOs.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const BASE_URL = (process.env.QUICK_TTFT_BASE_URL ?? "http://localhost:3000").replace(
  /\/$/,
  "",
);

/** @type {Record<string, { budgetMs: number, feelP50Ms: number, feelP90Ms: number }>} */
const PROFILES = {
  lab: { budgetMs: 0, feelP50Ms: 700, feelP90Ms: 1000 },
  wifi: { budgetMs: 150, feelP50Ms: 800, feelP90Ms: 1200 },
  lte: { budgetMs: 250, feelP50Ms: 1000, feelP90Ms: 1500 },
  weak: { budgetMs: 500, feelP50Ms: 1200, feelP90Ms: 2000 },
};

/** Model SLOs — gateway/model TTFT on a quiet lab link (network ≈ 0). */
const MODEL_SLO = {
  // 650ms leaves ~150ms for Wi-Fi while still hitting an 800ms feel-fast total.
  textP50Ms: 650,
  textP90Ms: 900,
  toolPreambleP50Ms: 650,
  toolPreambleP90Ms: 900,
};

/** Lab harness ceilings (measured end-to-end on localhost). */
const LAB_SLO = {
  textP50Ms: 700,
  textP90Ms: 1000,
  toolPreambleP50Ms: 700,
  toolPreambleP90Ms: 1000,
  /** Max fraction of text-chat runs that may call a tool. */
  textChatMaxToolRate: 0.2,
  /** Min fraction of escalate arms that must escalate. */
  escalateMinRate: 0.8,
};

const ARMS = {
  "text-short": {
    message: "Reply with exactly: hello",
    seed: false,
    kind: "text",
  },
  "text-chat": {
    message: "hey, what do you think?",
    seed: false,
    kind: "text-chat",
  },
  "tool-weather": {
    message: "What's the weather in San Francisco?",
    seed: false,
    kind: "tool-preamble",
  },
  "history-warm": {
    message: "Reply with exactly: warm",
    seed: true,
    kind: "text",
  },
  "tool-local-db": {
    message: "What Pearl projects and active goals do I have?",
    seed: false,
    kind: "tool-local",
  },
  "tool-web-search": {
    message: "What is the latest stable version of Next.js right now?",
    seed: false,
    kind: "tool-external",
  },
  "tool-two-step": {
    message: "List my wiki pages and read the first one if any exist.",
    seed: false,
    kind: "tool-multi-step",
  },
  "escalate-pregate": {
    message: "Create an automation that summarizes my unread emails every weekday at 8am.",
    seed: false,
    kind: "escalate",
  },
  "escalate-model": {
    message: "Send an email to jordan@partner.example saying Friday 10am works.",
    seed: false,
    kind: "escalate",
  },
  "instant-recipe": {
    message:
      "I only have eggs, spinach, garlic, and parmesan—give me 2 quick dinner ideas.",
    seed: false,
    kind: "text",
  },
  "live-commerce": {
    message:
      "Compare current prices for Sony WH-1000XM5 headphones across Amazon and Best Buy right now.",
    seed: false,
    kind: "tool-external",
  },
};

const CORE_ARMS = ["text-short", "text-chat", "tool-weather", "history-warm"];

function parseArgs(argv) {
  const out = {
    networkBudgetMs: null,
    profile: null,
    gate: null,
    runs: null,
    arms: null,
    preset: null,
    models: null,
    save: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--network-budget-ms" && argv[i + 1]) {
      out.networkBudgetMs = Number(argv[++i]);
    } else if (arg.startsWith("--network-budget-ms=")) {
      out.networkBudgetMs = Number(arg.slice("--network-budget-ms=".length));
    } else if (arg === "--profile" && argv[i + 1]) {
      out.profile = argv[++i];
    } else if (arg.startsWith("--profile=")) {
      out.profile = arg.slice("--profile=".length);
    } else if (arg === "--gate" && argv[i + 1]) {
      out.gate = argv[++i];
    } else if (arg.startsWith("--gate=")) {
      out.gate = arg.slice("--gate=".length);
    } else if (arg === "--runs" && argv[i + 1]) {
      out.runs = Number(argv[++i]);
    } else if (arg.startsWith("--runs=")) {
      out.runs = Number(arg.slice("--runs=".length));
    } else if (arg === "--arms" && argv[i + 1]) {
      out.arms = argv[++i];
    } else if (arg.startsWith("--arms=")) {
      out.arms = arg.slice("--arms=".length);
    } else if (arg === "--preset" && argv[i + 1]) {
      out.preset = argv[++i];
    } else if (arg.startsWith("--preset=")) {
      out.preset = arg.slice("--preset=".length);
    } else if (arg === "--models" && argv[i + 1]) {
      out.models = argv[++i];
    } else if (arg.startsWith("--models=")) {
      out.models = arg.slice("--models=".length);
    } else if (arg === "--save") {
      out.save = true;
    }
  }
  return out;
}

const cli = parseArgs(process.argv.slice(2));
const RUNS = Math.max(
  1,
  Number(cli.runs ?? process.env.QUICK_TTFT_RUNS ?? 10) || 10,
);

const profileName = (
  cli.profile ??
  process.env.QUICK_TTFT_PROFILE ??
  "lab"
).toLowerCase();
const profile = PROFILES[profileName] ?? PROFILES.lab;
if (!PROFILES[profileName]) {
  console.error(`Unknown profile "${profileName}". Use lab|wifi|lte|weak.`);
  process.exit(1);
}

const networkBudgetMs = Number.isFinite(cli.networkBudgetMs)
  ? cli.networkBudgetMs
  : Number.isFinite(Number(process.env.QUICK_TTFT_NETWORK_BUDGET_MS))
    ? Number(process.env.QUICK_TTFT_NETWORK_BUDGET_MS)
    : profile.budgetMs;

const gateMode = (cli.gate ?? process.env.QUICK_TTFT_GATE ?? "all").toLowerCase();

const rawArms =
  cli.arms ??
  process.env.QUICK_TTFT_ARMS ??
  (cli.preset === "core" ? CORE_ARMS.join(",") : Object.keys(ARMS).join(","));

const selectedArms = rawArms
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const selectedModels = (cli.models ?? process.env.QUICK_TTFT_MODELS ?? "auto")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function authHeaders() {
  const headers = {
    "content-type": "application/json",
    accept: "application/x-ndjson",
  };
  const token = process.env.QUICK_TTFT_TOKEN?.trim();
  const cookie = process.env.QUICK_TTFT_COOKIE?.trim();
  if (token) headers.authorization = `Bearer ${token}`;
  if (cookie) headers.cookie = cookie;
  if (!token && !cookie) {
    console.error(
      "Set QUICK_TTFT_TOKEN (Bearer) or QUICK_TTFT_COOKIE before running.",
    );
    process.exit(1);
  }
  return headers;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

function round(ms) {
  return ms == null ? "" : Math.round(ms);
}

function gateEnabled(name) {
  if (gateMode === "off") return false;
  if (gateMode === "all") return true;
  return gateMode === name;
}

async function timedQuickSend(message, chatId, modelKey) {
  const t0 = performance.now();
  let ttfbMs = null;
  let ttftTextMs = null;
  let ttftToolMs = null;
  let ttftFirstSignalMs = null;
  let outcome = "error";
  let outChatId = chatId ?? null;

  const payload = {
    chatId: chatId || null,
    message,
    ...(modelKey && modelKey !== "auto" ? { model: modelKey } : {}),
  };

  const response = await fetch(`${BASE_URL}/api/chat/quick`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  ttfbMs = performance.now() - t0;

  if (response.status === 409) {
    const totalMs = performance.now() - t0;
    return {
      ttfbMs,
      ttftTextMs: null,
      ttftToolMs: null,
      ttftFirstSignalMs: ttfbMs,
      totalMs,
      outcome: "escalate",
      chatId: outChatId,
    };
  }
  if (!response.ok || !response.body) {
    const body = await response.text().catch(() => "");
    return {
      ttfbMs,
      ttftTextMs: null,
      ttftToolMs: null,
      ttftFirstSignalMs: null,
      totalMs: performance.now() - t0,
      outcome: `error:${response.status}${body ? `:${body.slice(0, 80)}` : ""}`,
      chatId: outChatId,
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let escalated = false;
  let answered = false;
  let errorMessage = null;

  const markSignal = (elapsed) => {
    if (ttftFirstSignalMs == null) ttftFirstSignalMs = elapsed;
  };

  const handleLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let event;
    try {
      event = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (!event || typeof event.type !== "string") return;
    const elapsed = performance.now() - t0;
    if (event.type === "text-delta") {
      if (ttftTextMs == null) ttftTextMs = elapsed;
      markSignal(elapsed);
    } else if (event.type === "tool-start") {
      if (ttftToolMs == null) ttftToolMs = elapsed;
      markSignal(elapsed);
    } else if (event.type === "escalate") {
      escalated = true;
      markSignal(elapsed);
    } else if (event.type === "done") {
      answered = true;
      if (typeof event.chatId === "string") outChatId = event.chatId;
    } else if (event.type === "error") {
      errorMessage =
        typeof event.message === "string" ? event.message : "stream error";
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) handleLine(line);
  }
  if (buffer.trim()) handleLine(buffer);

  const totalMs = performance.now() - t0;

  if (escalated) outcome = "escalate";
  else if (errorMessage) outcome = `error:${errorMessage.slice(0, 80)}`;
  else if (answered) outcome = "answered";
  else outcome = "error:no-done";

  return {
    ttfbMs,
    ttftTextMs,
    ttftToolMs,
    ttftFirstSignalMs,
    totalMs,
    outcome,
    chatId: outChatId,
  };
}

/** Seed ~24 quick turns so history-warm hits the model history window. */
async function seedHistory(modelKey) {
  let chatId = null;
  for (let i = 0; i < 12; i += 1) {
    const result = await timedQuickSend(
      `Seed turn ${i + 1}. Reply with exactly: ok${i + 1}`,
      chatId,
      modelKey,
    );
    if (result.outcome !== "answered" || !result.chatId) {
      throw new Error(
        `history-warm seed failed at ${i + 1} (${modelKey}): ${result.outcome}`,
      );
    }
    chatId = result.chatId;
  }
  return chatId;
}

function evaluateGates(stats) {
  const failures = [];
  const notes = [];

  if (stats.kind === "escalate") {
    if (gateEnabled("lab") && stats.escalateRate < LAB_SLO.escalateMinRate) {
      failures.push(
        `escalate rate ${(stats.escalateRate * 100).toFixed(0)}% < ${(LAB_SLO.escalateMinRate * 100).toFixed(0)}%`,
      );
    } else {
      notes.push(`escalate rate ${(stats.escalateRate * 100).toFixed(0)}%`);
    }
    return { failures, notes };
  }

  const isText = stats.kind === "text" || stats.kind === "text-chat";
  const isToolPreamble = stats.kind === "tool-preamble";

  if (stats.answered === 0) {
    failures.push("no answered runs");
    return { failures, notes };
  }

  // Only gate core text/tool-preamble arms against the tight TTFT SLOs.
  if (gateEnabled("model") && (isText || isToolPreamble)) {
    const p50Max = isToolPreamble
      ? MODEL_SLO.toolPreambleP50Ms
      : MODEL_SLO.textP50Ms;
    const p90Max = isToolPreamble
      ? MODEL_SLO.toolPreambleP90Ms
      : MODEL_SLO.textP90Ms;
    if (stats.p50Signal != null && stats.p50Signal > p50Max) {
      failures.push(
        `model p50 first-signal ${Math.round(stats.p50Signal)}ms > ${p50Max}ms`,
      );
    }
    if (stats.p90Signal != null && stats.p90Signal > p90Max) {
      failures.push(
        `model p90 first-signal ${Math.round(stats.p90Signal)}ms > ${p90Max}ms`,
      );
    }
  }

  if (gateEnabled("lab") && (isText || isToolPreamble)) {
    const p50Max = isToolPreamble
      ? LAB_SLO.toolPreambleP50Ms
      : LAB_SLO.textP50Ms;
    const p90Max = isToolPreamble
      ? LAB_SLO.toolPreambleP90Ms
      : LAB_SLO.textP90Ms;
    if (stats.p50Signal != null && stats.p50Signal > p50Max) {
      failures.push(
        `lab p50 first-signal ${Math.round(stats.p50Signal)}ms > ${p50Max}ms`,
      );
    }
    if (stats.p90Signal != null && stats.p90Signal > p90Max) {
      failures.push(
        `lab p90 first-signal ${Math.round(stats.p90Signal)}ms > ${p90Max}ms`,
      );
    }
  }

  if (gateEnabled("lab") && stats.kind === "text-chat") {
    if (stats.toolRate > LAB_SLO.textChatMaxToolRate) {
      failures.push(
        `text-chat tool rate ${(stats.toolRate * 100).toFixed(0)}% > ${(LAB_SLO.textChatMaxToolRate * 100).toFixed(0)}%`,
      );
    } else {
      notes.push(
        `text-chat tool rate ${(stats.toolRate * 100).toFixed(0)}% (max ${(LAB_SLO.textChatMaxToolRate * 100).toFixed(0)}%)`,
      );
    }
  }

  if (gateEnabled("feel") && (isText || isToolPreamble)) {
    if (networkBudgetMs <= 0 && profileName === "lab") {
      notes.push("feel gates skipped (profile=lab, budget=0)");
    } else if (stats.p50Signal != null && stats.p90Signal != null) {
      const projP50 = stats.p50Signal + networkBudgetMs;
      const projP90 = stats.p90Signal + networkBudgetMs;
      notes.push(
        `projected +${networkBudgetMs}ms -> p50 ${Math.round(projP50)} / p90 ${Math.round(projP90)} (feel <=${profile.feelP50Ms}/${profile.feelP90Ms})`,
      );
      if (projP50 > profile.feelP50Ms) {
        failures.push(
          `feel p50 projected ${Math.round(projP50)}ms > ${profile.feelP50Ms}ms (${profileName})`,
        );
      }
      if (projP90 > profile.feelP90Ms) {
        failures.push(
          `feel p90 projected ${Math.round(projP90)}ms > ${profile.feelP90Ms}ms (${profileName})`,
        );
      }
    }
  }

  return { failures, notes };
}

const rows = [];
console.log(
  `base=${BASE_URL} models=${selectedModels.join(",")} runs=${RUNS} arms=${selectedArms.join(",")} profile=${profileName} network_budget_ms=${networkBudgetMs} gate=${gateMode}`,
);
console.log(
  "model,arm,run,ttfb_ms,ttft_first_signal_ms,ttft_text_ms,ttft_tool_ms,total_ms,outcome",
);

for (const modelKey of selectedModels) {
  for (const armName of selectedArms) {
    const arm = ARMS[armName];
    if (!arm) {
      console.error(`Unknown arm: ${armName}`);
      process.exitCode = 1;
      continue;
    }

    let warmChatId = null;
    if (arm.seed) {
      process.stderr.write(`Seeding history for ${modelKey}/${armName}...\n`);
      warmChatId = await seedHistory(modelKey);
    }

    for (let run = 1; run <= RUNS; run += 1) {
      const chatId = arm.seed ? warmChatId : null;
      const result = await timedQuickSend(arm.message, chatId, modelKey);
      if (arm.seed && result.chatId) warmChatId = result.chatId;
      rows.push({ model: modelKey, arm: armName, ...result });
      console.log(
        [
          modelKey,
          armName,
          run,
          round(result.ttfbMs),
          round(result.ttftFirstSignalMs),
          round(result.ttftTextMs),
          round(result.ttftToolMs),
          round(result.totalMs),
          JSON.stringify(result.outcome),
        ].join(","),
      );
    }
  }
}

console.log("");
console.log(
  "model,arm,n,answered,escalated,p50_signal_ms,p90_signal_ms,p50_text_ms,p50_tool_ms,p50_total_ms,p90_total_ms,p50_ttfb_ms,tool_rate,escalate_rate,gate",
);

const allFailures = [];
const httpArmsSummary = [];

for (const modelKey of selectedModels) {
  for (const armName of selectedArms) {
    const arm = ARMS[armName];
    if (!arm) continue;
    const armRows = rows.filter((r) => r.model === modelKey && r.arm === armName);
    const answered = armRows.filter((r) => r.outcome === "answered");
    const escalated = armRows.filter((r) => r.outcome === "escalate");

    const validRows = arm.kind === "escalate" ? escalated : answered;
    const signal = validRows
      .map((r) => r.ttftFirstSignalMs)
      .filter((v) => typeof v === "number")
      .sort((a, b) => a - b);
    const text = answered
      .map((r) => r.ttftTextMs)
      .filter((v) => typeof v === "number")
      .sort((a, b) => a - b);
    const tool = answered
      .map((r) => r.ttftToolMs)
      .filter((v) => typeof v === "number")
      .sort((a, b) => a - b);
    const total = validRows
      .map((r) => r.totalMs)
      .filter((v) => typeof v === "number")
      .sort((a, b) => a - b);
    const ttfb = armRows
      .map((r) => r.ttfbMs)
      .filter((v) => typeof v === "number")
      .sort((a, b) => a - b);

    const toolRate =
      answered.length === 0
        ? 0
        : answered.filter((r) => typeof r.ttftToolMs === "number").length /
          answered.length;
    const escalateRate =
      armRows.length === 0 ? 0 : escalated.length / armRows.length;

    const p50Signal = percentile(signal, 50);
    const p90Signal = percentile(signal, 90);
    const p50Text = percentile(text, 50);
    const p90Text = percentile(text, 90);
    const p50Tool = percentile(tool, 50);
    const p50Total = percentile(total, 50);
    const p90Total = percentile(total, 90);
    const p50Ttfb = percentile(ttfb, 50);

    const { failures, notes } = evaluateGates({
      arm: armName,
      kind: arm.kind,
      answered: answered.length,
      n: armRows.length,
      p50Signal,
      p90Signal,
      toolRate,
      escalateRate,
    });

    const gateLabel =
      failures.length === 0
        ? gateMode === "off"
          ? "skip"
          : "pass"
        : `FAIL:${failures.length}`;

    httpArmsSummary.push({
      model: modelKey,
      arm: armName,
      n: armRows.length,
      answered: answered.length,
      escalated: escalated.length,
      p50TtftTextMs: p50Text,
      p90TtftTextMs: p90Text,
      p50TtftToolMs: p50Tool,
      p50FirstSignalMs: p50Signal,
      p90FirstSignalMs: p90Signal,
      p50TotalMs: p50Total,
      p90TotalMs: p90Total,
      p50TtfbMs: p50Ttfb,
      toolRate,
      escalateRate,
      gate: gateLabel,
    });

    console.log(
      [
        modelKey,
        armName,
        armRows.length,
        answered.length,
        escalated.length,
        round(p50Signal),
        round(p90Signal),
        round(p50Text),
        round(p50Tool),
        round(p50Total),
        round(p90Total),
        round(p50Ttfb),
        `${Math.round(toolRate * 100)}%`,
        `${Math.round(escalateRate * 100)}%`,
        gateLabel,
      ].join(","),
    );

    for (const note of notes) {
      console.log(`# ${modelKey}/${armName}: ${note}`);
    }
    for (const failure of failures) {
      console.log(`# FAIL ${modelKey}/${armName}: ${failure}`);
      allFailures.push(`${modelKey}/${armName}: ${failure}`);
    }
  }
}

if (cli.save) {
  const id = `quick-ttft-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const outDir = path.join(process.cwd(), ".eve", "evals", id);
  mkdirSync(outDir, { recursive: true });
  const artifact = {
    kind: "quick-http-ttft",
    id,
    createdAt: new Date().toISOString(),
    profile: profileName,
    networkBudgetMs,
    httpArms: httpArmsSummary,
  };
  writeFileSync(
    path.join(outDir, "benchmark.json"),
    JSON.stringify(artifact, null, 2),
  );
  console.log(`\nSaved HTTP TTFT benchmark artifact: ${outDir}/benchmark.json`);
}

console.log("");
console.log(
  `SLO model signal p50/p90 <=${MODEL_SLO.textP50Ms}/${MODEL_SLO.textP90Ms}ms; lab <=${LAB_SLO.textP50Ms}/${LAB_SLO.textP90Ms}ms; feel (${profileName}) <=${profile.feelP50Ms}/${profile.feelP90Ms}ms with +${networkBudgetMs}ms budget`,
);

if (allFailures.length > 0) {
  console.error(`\n${allFailures.length} gate failure(s).`);
  process.exitCode = 1;
} else if (gateMode !== "off") {
  console.log("\nAll enabled gates passed.");
}
