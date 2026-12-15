// Use a disposable test account. This performs real, billed sends only with --live.
import { Client } from "eve/client";
import { setTimeout as delay } from "node:timers/promises";
import { resolveRecordedModelCost } from "../lib/billing/provider-pricing.ts";

const sol = "gpt-6.2-sol";
const prompts = {
  simple: ["What is the capital of Portugal?", "Which river flows through it?"],
  reflection: ["I keep volunteering for projects, then feel resentful about my time. Help me understand that pattern.", "Why?"],
  tool: ["What's the weather in Tokyo?", "And tomorrow?"],
  modes: [
    "Research the MDN Promise API that preserves input order when some promises reject. Cite MDN.",
    "Now implement that in a short TypeScript snippet here. No file changes.",
    "Change it to return null for rejections.",
  ],
  long: Array.from({ length: 100 }, (_, i) => {
    if (!i) return "For this conversation only: our book club chose Alder, and Tuesday. Venue undecided. Acknowledge briefly.";
    if (i === 24) return "Correction: the day is Thursday now. Acknowledge briefly.";
    if (i === 99) return "Return just the club name, corrected day, and what remains undecided.";
    return `Suggest one distinct discussion topic for meeting ${i + 1} in under 15 words.`;
  }),
};

export function summarize(samples) {
  const completed = samples.filter(s => s.ok);
  function percentile(key, fraction) {
    const values = completed.map(s => s[key]).filter(Number.isFinite).sort((a,b) => a-b);
    return values[Math.ceil(values.length * fraction) - 1] ?? null;
  }
  const priced = completed.length > 0 && completed.every(s => Number.isFinite(s.costUsd));
  return {
    turns: samples.length, failures: samples.length - completed.length,
    prewarmP50: percentile("prewarmMs", .5), prewarmP90: percentile("prewarmMs", .9),
    preparedP50: percentile("preparedMs", .5), preparedP90: percentile("preparedMs", .9),
    acceptedP50: percentile("acceptedMs", .5), acceptedP90: percentile("acceptedMs", .9),
    modelP50: percentile("modelMs", .5), modelP90: percentile("modelMs", .9),
    totalP50: percentile("totalMs", .5), totalP90: percentile("totalMs", .9),
    textP50: percentile("textMs", .5), textP90: percentile("textMs", .9),
    toolP50: percentile("toolMs", .5), toolP90: percentile("toolMs", .9),
    usefulToolP50: percentile("usefulToolMs", .5), usefulToolP90: percentile("usefulToolMs", .9),
    modelCalls: samples.reduce((sum,s) => sum + (s.modelCalls ?? 0), 0),
    childStarts: samples.reduce((sum,s) => sum + (s.childStarts ?? 0), 0),
    promptTokens: completed.reduce((sum,s) => sum + (s.newInput ?? 0) + (s.cacheReads ?? 0), 0),
    medianUsd: priced ? percentile("costUsd", .5) : null,
    totalUsd: priced ? completed.reduce((sum,s) => sum + s.costUsd, 0) : null,
    cacheReads: completed.reduce((sum,s) => sum + (s.cacheReads ?? 0), 0),
    newInput: completed.reduce((sum,s) => sum + (s.newInput ?? 0), 0),
    output: completed.reduce((sum,s) => sum + (s.output ?? 0), 0),
  };
}

export async function measure(events, start, sample) {
  let reply = "", cost = 0, priced = true, calls = 0, requested = 0;
  for await (const event of events) {
    const ms = Math.round(performance.now() - start);
    const d = event.data ?? event;
    switch (event.type) {
      case "model.requested": requested++; sample.modelMs ??= ms; break;
      case "delivery.consumed": sample.consumedMs ??= ms; break;
      case "child.opened": sample.childStarts = (sample.childStarts ?? 0) + 1; break;
      case "call.requested": case "tool-start": {
        sample.toolMs ??= ms;
        const name = d.capability?.name ?? d.toolName;
        if (name && d.capability?.kind !== "agent" && !/^(?:eve__search|eve__skill|todo)$/.test(name)) {
          sample.usefulToolMs ??= ms;
        }
        break;
      }
      case "content.delta": case "text-delta":
        if ((!d.kind || d.kind === "text") && d.delta) {
          if (d.delta.trim()) sample.textMs ??= ms;
          reply += d.delta;
        }
        break;
      case "context.started": if (d.kind === "compaction") sample.compacted = true; break;
      case "turn.settled": sample.ok = d.outcome === "completed"; break;
      case "done": sample.ok = true; break;
    }
    if ((event.type === "usage.recorded" || event.type === "done") && d.usage) {
      const u = d.usage;
      if (event.type === "done" || !d.kind || d.kind === "model") calls++;
      sample.cacheReads += u.cacheReadTokens ?? 0;
      sample.newInput += Math.max(0, (u.inputTokens ?? 0) - (u.cacheReadTokens ?? 0));
      sample.output += u.outputTokens ?? 0;
      const price = resolveRecordedModelCost({
        ...u, kind: d.kind,
        modelId: d.modelId?.replace(/^gateway\//, "") ??
          (event.type === "done" || d.kind === "model" ? `openai/${sol}` : undefined),
      });
      if (!Number.isFinite(price.costUsd) || price.costUsd <= 0) priced = false;
      else cost += price.costUsd;
    }
  }
  // A missing usage event in a multi-step turn is not a free call.
  sample.modelCalls = Math.max(calls, requested);
  sample.costUsd = calls && calls >= requested && priced ? cost : null;
  sample.totalMs = Math.round(performance.now() - start);
  sample.ok &&= !!reply.trim();
  if (sample.scenario === "modes" && sample.childStarts) sample.ok = false;
  if (sample.index === 99) {
    sample.recall = /alder/i.test(reply) && /thursday/i.test(reply) && /venue|location/i.test(reply) && !/tuesday/i.test(reply);
  }
  if (sample.scenario === "simple") {
    sample.correct = (sample.index ? /\b(tagus|tejo)\b/i : /\blisbon\b/i).test(reply);
    sample.ok &&= sample.correct && sample.toolMs == null;
  }
}

// Transport and model-cost gates only. A delta is not evidence of a paint.
export function passesTransportGate(warm, control) {
  return Boolean(warm && control && warm.turns >= 10 && warm.turns === control.turns &&
    !warm.failures && !control.failures && Number.isFinite(warm.textP50) && warm.textP50 <= 1000 &&
    Number.isFinite(warm.textP90) && warm.textP90 <= 2000 && warm.medianUsd > 0 &&
    control.medianUsd > 0 && warm.medianUsd <= control.medianUsd * 1.1);
}

export function passesComparison(first) {
  // Compare like-for-like Sol medium even when testing adaptive effort too.
  return passesTransportGate(first.warm, first.quick) &&
    (!first.adaptive || passesTransportGate(first.adaptive, first.quick));
}

async function* quickEvents(response, state) {
  let buffer = "";
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (buffer + chunk).split("\n");
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line);
      if (event.type === "done") state.chatId = event.chatId;
      yield event;
    }
  }
}

async function run() {
  const args = process.argv.slice(2);
  const option = (name, fallback) => args.find(a => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
  const scenario = option("scenario", "simple");
  const runs = Number(option("runs", "1"));
  const defaults = scenario === "modes" ? "cold,warm" :
    scenario === "long" ? "warm,adaptive" : "quick,cold,warm,adaptive";
  const arms = option("arms", defaults).split(",");
  if (!Object.hasOwn(prompts, scenario) || !Number.isSafeInteger(runs) || runs < 1 ||
      (scenario === "modes" && arms.includes("quick")) ||
      arms.length !== new Set(arms).size ||
      !arms.every(a => ["quick","cold","warm","adaptive"].includes(a))) throw Error("Invalid scenario, runs or arms");
  if (args.includes("--gate") &&
      (scenario !== "simple" || runs < 10 || !arms.includes("quick") || !arms.includes("warm"))) {
    throw Error("--gate requires the simple scenario, quick and warm arms, and at least 10 runs");
  }
  const sends = runs * prompts[scenario].length * arms.length;
  if (!args.includes("--live")) {
    console.log({ scenario, arms, runs, plannedSends: sends, live: false });
    return;
  }
  const { QUICK_TTFT_BASE_URL: baseUrl, QUICK_TTFT_TOKEN: token, QUICK_TTFT_COOKIE: cookie } = process.env;
  if (!baseUrl || (!token && !cookie)) throw Error("Set QUICK_TTFT_BASE_URL and a test account QUICK_TTFT_TOKEN or QUICK_TTFT_COOKIE");
  const headers = token ? { authorization: `Bearer ${token}` } : { cookie };
  const client = new Client({ baseUrl, headers });
  const post = async (path, body) => {
    const response = await fetch(new URL(path,baseUrl), {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(90_000),
      headers: {...headers, "content-type": "application/json", "x-pearl-benchmark": "1"},
      body: JSON.stringify(body),
    });
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    return response;
  };
  const samples = [];
  const starts = {quick: [], eve: []};
  async function pace(arm) {
    const quick = arm === "quick";
    const times = quick ? starts.quick : starts.eve;
    const limit = quick ? 40 : 25;
    if (times.length === limit) {
      const pauseMs = times.shift() + 3_601_000 - Date.now();
      if (pauseMs > 0) {
        console.log(JSON.stringify({arm, quotaPauseMs: pauseMs}));
        await delay(pauseMs);
      }
    }
    times.push(Date.now());
  }
  for (let run = 0; run < runs; run++) {
    for (const arm of arms) {
      const state = {};
      let session;
      try {
        await pace(arm);
        if (arm === "warm" || arm === "adaptive") {
          const before = performance.now();
          ({ session } = await client.sessions.create());
          state.prewarmMs = Math.round(performance.now() - before);
        }
        for (const [index,message] of prompts[scenario].entries()) {
          if (index) await pace(arm);
          const start = performance.now();
          const sample = { scenario, arm, run, index, ok: false, cacheReads: 0, newInput: 0, output: 0,
            prewarmMs: index === 0 ? state.prewarmMs : undefined };
          samples.push(sample);
          if (arm === "quick") {
            const response = await post("/api/chat/quick", {message, chatId: state.chatId, model: sol});
            sample.acceptedMs = Math.round(performance.now() - start);
            await measure(quickEvents(response,state),start,sample);
          } else {
            const prep = await (await post("/api/chats/prepare", {
              message,chatId: state.chatId, session: session?.state, requestId: crypto.randomUUID(),
            })).json();
            if (!prep.allowed) throw Error("Preparation denied");
            state.chatId = prep.chat.id;
            sample.preparedMs = Math.round(performance.now() - start);
            const clientContext = {eveChatId: state.chatId, ...(arm === "adaptive" ? {} : {eveModelSelection:sol})};
            let delivery;
            if (session) delivery = await session.send(message,{clientContext});
            else ({session,delivery} = await client.sessions.create({message,clientContext}));
            sample.acceptedMs = Math.round(performance.now() - start);
            await measure(delivery.stream({signal:AbortSignal.timeout(90_000)}),start,sample);
          }
          console.log(JSON.stringify(sample));
          if (!sample.ok || sample.recall === false) { process.exitCode = 1; break; }
        }
      } catch (error) {
        const sample = samples.at(-1);
        const failed = sample?.arm === arm && sample.run === run && !sample.ok
          ? sample : {scenario, arm, run, index: 0, ok: false};
        if (failed !== sample) samples.push(failed);
        console.log(JSON.stringify({...failed, failure: error.name, unusedPrewarm: Boolean(session && !failed.acceptedMs && !failed.index)}));
        process.exitCode = 1;
        // Never retry a potentially admitted send or continue charging a failing target.
        return;
      } finally {
        if (session) await session.end();
      }
    }
  }
  const first = {};
  for (const arm of arms) {
    const rows = samples.filter(s => s.arm === arm);
    first[arm] = summarize(rows.filter(s => !s.index));
    const all = summarize(rows);
    const conversationUsd = rows.length === runs * prompts[scenario].length && !all.failures && all.totalUsd != null
      ? all.totalUsd / runs : null;
    console.log(JSON.stringify({arm, first:first[arm], followup:summarize(rows.filter(s => s.index)), all, conversationUsd}));
  }
  if (args.includes("--gate") && !passesComparison(first)) process.exitCode = 1;
}

if (import.meta.main) await run();
