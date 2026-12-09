/**
 * Measure quick-path time-to-first-token against a running Pearl server.
 *
 *   QUICK_TTFT_TOKEN=<bearer> node --env-file=.env.local scripts/quick-path-ttft.mjs
 *   QUICK_TTFT_COOKIE='better-auth.session_token=…' node scripts/quick-path-ttft.mjs
 *
 * Env / flags:
 *   QUICK_TTFT_BASE_URL          default http://localhost:3000
 *   QUICK_TTFT_TOKEN             Authorization Bearer (preferred for mobile-style auth)
 *   QUICK_TTFT_COOKIE            Cookie header value (web session)
 *   QUICK_TTFT_RUNS              runs per arm (default 10)
 *   QUICK_TTFT_ARMS              comma list (default all)
 *   QUICK_TTFT_NETWORK_BUDGET_MS extra ms for device projection (or --network-budget-ms)
 *   QUICK_TTFT_PROFILE           lab|wifi|lte|weak (or --profile) — sets budget + feel ceilings
 *   QUICK_TTFT_GATE              all|model|lab|feel|off (default all)
 *
 * Exit 1 when gated arms fail their SLOs.
 */

const BASE_URL = (process.env.QUICK_TTFT_BASE_URL ?? "http://localhost:3000").replace(
  /\/$/,
  "",
);
const RUNS = Math.max(1, Number(process.env.QUICK_TTFT_RUNS ?? 10) || 10);

/** @type {Record<string, { budgetMs: number, feelP50Ms: number, feelP90Ms: number }>} */
const PROFILES = {
  lab: { budgetMs: 0, feelP50Ms: 700, feelP90Ms: 1000 },
  wifi: { budgetMs: 150, feelP50Ms: 800, feelP90Ms: 1200 },
  lte: { budgetMs: 250, feelP50Ms: 1000, feelP90Ms: 1500 },
  weak: { budgetMs: 500, feelP50Ms: 1200, feelP90Ms: 2000 },
};

/** Model SLOs — gateway/model TTFT on a quiet lab link (network ≈ 0). */
const MODEL_SLO = {
  // 650ms leaves ~150ms for Wi‑Fi while still hitting an 800ms feel-fast total.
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
};

function parseArgs(argv) {
  /** @type {{ networkBudgetMs: number | null, profile: string | null, gate: string | null }} */
  const out = { networkBudgetMs: null, profile: null, gate: null };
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
    }
  }
  return out;
}

const cli = parseArgs(process.argv.slice(2));
const profileName = (
  cli.profile ??
  process.env.QUICK_TTFT_PROFILE ??
  "lab"
).toLowerCase();
const profile = PROFILES[profileName] ?? PROFILES.lab;
if (!PROFILES[profileName]) {
  console.error(
    `Unknown profile "${profileName}". Use lab|wifi|lte|weak.`,
  );
  process.exit(1);
}

const networkBudgetMs = Number.isFinite(cli.networkBudgetMs)
  ? cli.networkBudgetMs
  : Number.isFinite(Number(process.env.QUICK_TTFT_NETWORK_BUDGET_MS))
    ? Number(process.env.QUICK_TTFT_NETWORK_BUDGET_MS)
    : profile.budgetMs;

const gateMode = (
  cli.gate ??
  process.env.QUICK_TTFT_GATE ??
  "all"
).toLowerCase();

const selectedArms = (process.env.QUICK_TTFT_ARMS ?? Object.keys(ARMS).join(","))
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function authHeaders() {
  const headers = { "content-type": "application/json", accept: "application/x-ndjson" };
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

/**
 * @returns {Promise<{
 *   ttfbMs: number | null,
 *   ttftTextMs: number | null,
 *   ttftToolMs: number | null,
 *   outcome: string,
 *   chatId: string | null,
 * }>}
 */
async function timedQuickSend(message, chatId) {
  const t0 = performance.now();
  let ttfbMs = null;
  let ttftTextMs = null;
  let ttftToolMs = null;
  let outcome = "error";
  let outChatId = chatId ?? null;

  const response = await fetch(`${BASE_URL}/api/chat/quick`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      chatId: chatId || null,
      message,
    }),
  });
  ttfbMs = performance.now() - t0;

  if (response.status === 409) {
    return {
      ttfbMs,
      ttftTextMs: null,
      ttftToolMs: null,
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
    if (event.type === "text-delta" && ttftTextMs == null) {
      ttftTextMs = performance.now() - t0;
    } else if (event.type === "tool-start" && ttftToolMs == null) {
      ttftToolMs = performance.now() - t0;
    } else if (event.type === "escalate") {
      escalated = true;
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

  if (escalated) outcome = "escalate";
  else if (errorMessage) outcome = `error:${errorMessage.slice(0, 80)}`;
  else if (answered) outcome = "answered";
  else outcome = "error:no-done";

  return { ttfbMs, ttftTextMs, ttftToolMs, outcome, chatId: outChatId };
}

/** Seed ~24 quick turns so history-warm hits the model history window. */
async function seedHistory() {
  let chatId = null;
  for (let i = 0; i < 12; i += 1) {
    const result = await timedQuickSend(
      `Seed turn ${i + 1}. Reply with exactly: ok${i + 1}`,
      chatId,
    );
    if (result.outcome !== "answered" || !result.chatId) {
      throw new Error(
        `history-warm seed failed at ${i + 1}: ${result.outcome}`,
      );
    }
    chatId = result.chatId;
  }
  return chatId;
}

/**
 * @param {{
 *   arm: string,
 *   kind: string,
 *   answered: number,
 *   n: number,
 *   p50Text: number | null,
 *   p90Text: number | null,
 *   toolRate: number,
 * }} stats
 */
function evaluateGates(stats) {
  /** @type {string[]} */
  const failures = [];
  /** @type {string[]} */
  const notes = [];

  const isText =
    stats.kind === "text" || stats.kind === "text-chat";
  const isToolPreamble = stats.kind === "tool-preamble";

  if (stats.answered === 0) {
    failures.push("no answered runs");
    return { failures, notes };
  }

  if (gateEnabled("model") && (isText || isToolPreamble)) {
    const p50Max = isToolPreamble
      ? MODEL_SLO.toolPreambleP50Ms
      : MODEL_SLO.textP50Ms;
    const p90Max = isToolPreamble
      ? MODEL_SLO.toolPreambleP90Ms
      : MODEL_SLO.textP90Ms;
    if (stats.p50Text != null && stats.p50Text > p50Max) {
      failures.push(
        `model p50 text ${Math.round(stats.p50Text)}ms > ${p50Max}ms`,
      );
    }
    if (stats.p90Text != null && stats.p90Text > p90Max) {
      failures.push(
        `model p90 text ${Math.round(stats.p90Text)}ms > ${p90Max}ms`,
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
    if (stats.p50Text != null && stats.p50Text > p50Max) {
      failures.push(
        `lab p50 text ${Math.round(stats.p50Text)}ms > ${p50Max}ms`,
      );
    }
    if (stats.p90Text != null && stats.p90Text > p90Max) {
      failures.push(
        `lab p90 text ${Math.round(stats.p90Text)}ms > ${p90Max}ms`,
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

  // Feel gates: project lab measurement + network budget onto device ceilings.
  if (gateEnabled("feel") && (isText || isToolPreamble)) {
    if (networkBudgetMs <= 0 && profileName === "lab") {
      notes.push("feel gates skipped (profile=lab, budget=0)");
    } else if (stats.p50Text != null && stats.p90Text != null) {
      const projP50 = stats.p50Text + networkBudgetMs;
      const projP90 = stats.p90Text + networkBudgetMs;
      notes.push(
        `projected +${networkBudgetMs}ms → p50 ${Math.round(projP50)} / p90 ${Math.round(projP90)} (feel ≤${profile.feelP50Ms}/${profile.feelP90Ms})`,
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
  `base=${BASE_URL} runs=${RUNS} arms=${selectedArms.join(",")} profile=${profileName} network_budget_ms=${networkBudgetMs} gate=${gateMode}`,
);
console.log("arm,run,ttfb_ms,ttft_text_ms,ttft_tool_ms,outcome");

for (const armName of selectedArms) {
  const arm = ARMS[armName];
  if (!arm) {
    console.error(`Unknown arm: ${armName}`);
    process.exitCode = 1;
    continue;
  }

  let warmChatId = null;
  if (arm.seed) {
    process.stderr.write(`Seeding history for ${armName}…\n`);
    warmChatId = await seedHistory();
  }

  for (let run = 1; run <= RUNS; run += 1) {
    const chatId = arm.seed ? warmChatId : null;
    const result = await timedQuickSend(arm.message, chatId);
    if (arm.seed && result.chatId) warmChatId = result.chatId;
    rows.push({ arm: armName, ...result });
    console.log(
      [
        armName,
        run,
        round(result.ttfbMs),
        round(result.ttftTextMs),
        round(result.ttftToolMs),
        JSON.stringify(result.outcome),
      ].join(","),
    );
  }
}

console.log("");
console.log(
  "arm,n,answered,p50_ttft_text_ms,p90_ttft_text_ms,p50_ttft_tool_ms,p90_ttft_tool_ms,p50_ttfb_ms,tool_rate,gate",
);

/** @type {string[]} */
const allFailures = [];

for (const armName of selectedArms) {
  const arm = ARMS[armName];
  if (!arm) continue;
  const armRows = rows.filter((r) => r.arm === armName);
  const answered = armRows.filter((r) => r.outcome === "answered");
  const text = answered
    .map((r) => r.ttftTextMs)
    .filter((v) => typeof v === "number")
    .sort((a, b) => a - b);
  const tool = answered
    .map((r) => r.ttftToolMs)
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

  const p50Text = percentile(text, 50);
  const p90Text = percentile(text, 90);
  const { failures, notes } = evaluateGates({
    arm: armName,
    kind: arm.kind,
    answered: answered.length,
    n: armRows.length,
    p50Text,
    p90Text,
    toolRate,
  });

  const gateLabel =
    failures.length === 0
      ? gateMode === "off"
        ? "skip"
        : "pass"
      : `FAIL:${failures.length}`;

  console.log(
    [
      armName,
      armRows.length,
      answered.length,
      round(p50Text),
      round(p90Text),
      round(percentile(tool, 50)),
      round(percentile(tool, 90)),
      round(percentile(ttfb, 50)),
      `${Math.round(toolRate * 100)}%`,
      gateLabel,
    ].join(","),
  );

  for (const note of notes) {
    console.log(`# ${armName}: ${note}`);
  }
  for (const failure of failures) {
    console.log(`# FAIL ${armName}: ${failure}`);
    allFailures.push(`${armName}: ${failure}`);
  }
}

console.log("");
console.log(
  `SLO model text p50/p90 ≤${MODEL_SLO.textP50Ms}/${MODEL_SLO.textP90Ms}ms; lab ≤${LAB_SLO.textP50Ms}/${LAB_SLO.textP90Ms}ms; feel (${profileName}) ≤${profile.feelP50Ms}/${profile.feelP90Ms}ms with +${networkBudgetMs}ms budget`,
);

if (allFailures.length > 0) {
  console.error(`\n${allFailures.length} gate failure(s).`);
  process.exitCode = 1;
} else if (gateMode !== "off") {
  console.log("\nAll enabled gates passed.");
}
