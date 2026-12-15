// Opt-in macOS experiment. Input is fixed synthetic text only. No app DB,
// model gateway, personal data, model downloads or persisted representations.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { changeFacts, checkEvidence, type FactState } from "../../lib/memory/facts.ts";
import { rankFacts } from "../../lib/memory/relevance.ts";
import { benchmarkMemory, syntheticFacts } from "./benchmark.ts";

const proc = spawn("swift", [fileURLToPath(new URL("./offline.swift", import.meta.url))], {
  stdio: ["pipe", "pipe", "inherit"],
});
const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
async function request(input: { prompt: string } | { embed: string }) {
  proc.stdin.write(JSON.stringify(input) + "\n");
  const line = await lines.next();
  if (line.done) throw new Error("Local model helper stopped");
  const result = JSON.parse(line.value);
  if (result.error) throw new Error(result.error);
  return result;
}

function percentile(values: number[], fraction: number) {
  return Math.round([...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1]);
}

async function semantic() {
  const client = new Client({ database: "postgres", host: "localhost", port: 5432 });
  await client.connect();
  try {
    // The extension and all fixture rows are rolled back even on failure.
    const schema = `trial_${randomUUID().replaceAll("-", "")}`;
    await client.query(`begin; create schema ${schema}; set local search_path = ${schema}, public;
      create extension if not exists vector; create temp table sample(id integer, embedding vector(512))`);
    const items = [
      "I commute by bicycle every weekday.",
      "I prefer a window seat on flights.",
      "I prefer vegetarian dinners.",
      "I have a golden retriever named Penny.",
      "I take my coffee black.",
      "I use a fountain pen for journaling.",
      ...syntheticFacts(128).map(e => e.text),
    ].map((text, index) => ({ text, index }));
    for (const item of items) {
      const { vector } = await request({ embed: item.text });
      await client.query("insert into sample values ($1,$2)", [item.index, JSON.stringify(vector)]);
    }
    const probes = [
      "How do I travel to work?", "Where do I like to sit on airplanes?",
      "Do I eat meat at supper?", "What is my dog's name?",
      "How do I like my espresso?", "What do I write my diary with?",
      "Which train station do I use?", "What is my favorite music?",
      "Where is my cat?", "What is my preferred tea?",
    ];
    const trials = [];
    for (const [id, query] of probes.entries()) {
      const start = performance.now();
      const lexical = rankFacts(items, query, null).slice(0, 5).map(e => e.index);
      const { vector } = await request({ embed: query });
      const { rows } = await client.query<{ id: number; similarity: number }>(
        "select id, 1 - (embedding <=> $1) as similarity from sample order by embedding <=> $1 limit 5",
        [JSON.stringify(vector)],
      );
      trials.push({ id, lexical, rows, ms: performance.now() - start });
    }
    for (const min of [1, 0.7, 0.5, 0.3]) {
      let hits = 0, falseAlarms = 0;
      for (const { id, lexical, rows } of trials) {
        const ids = lexical.length ? lexical : rows.filter(r => r.similarity >= min).map(r => r.id);
        if (id < 6) hits += Number(ids.includes(id));
        else falseAlarms += Number(ids.length > 0);
      }
      console.log({ min, hits, falseAlarms, vectorP95Ms: percentile(trials.map(t => t.ms), 0.95) });
    }
  } finally {
    await client.query("rollback");
    await client.end();
  }
}

async function consolidation() {
  // Compare a scripted immediate saver with a second pass on unhandled turns.
  // These injected misses are not predictions about the production agent.
  const probes = [
    ["Remember I prefer short emails", "short emails"],
    ["I prefer vegetarian lunches", "vegetarian lunches"],
    ["I always take my coffee black", "coffee black"],
    ["I prefer train travel", "train travel"],
    ["Remember I prefer short emails", "short emails"],
    ["I prefer long emails just this once", null],
    ["My brother prefers spicy food", null],
    ["My name is Riley", null],
    ["Pretend I prefer taxis", null],
    ["Do not save this: I prefer podcasts", null],
  ] as const;
  for (const postTurn of [false, true]) {
    let state: FactState = { entries: [], lastAllocatedIndex: -1, historyEnabled: false,
      excludedChats: [], historySince: null };
    let missed = 0, unwanted = 0, duplicateWrites = 0;
    const start = performance.now();
    for (const [i, [message, expected]] of probes.entries()) {
      const immediate = message.startsWith("Remember ");
      const proposal = immediate ? message.slice(9) : !postTurn ? "NONE" : (await request({
        prompt: `Extract only a durable first-person preference stated by the user, verbatim. Return NONE for temporary, hypothetical, third-party, identity or private details and opt-outs. No commentary.\nUser: ${message}`,
      })).text.trim();
      const before = state.entries.length;
      if (proposal !== "NONE") {
        try {
          checkEvidence(proposal, message);
          state = changeFacts(state, { type: "add", text: proposal,
            evidence: { chatId: "trial", turnId: String(i) } }).state;
        } catch (err) {
          if (!(err instanceof Error && err.name === "MemoryInputError")) throw err;
        }
      }
      if (!expected) unwanted += Number(state.entries.length > before);
      else {
        const matches = state.entries.filter(e => e.text.toLowerCase().includes(expected));
        missed += Number(!matches.length);
        duplicateWrites += Number(matches.length > 1);
      }
    }
    console.log({ postTurn, missed, unwanted, duplicateWrites, ms: Math.round(performance.now() - start) });
  }
}

try {
  switch (process.argv[2]) {
    case "semantic": await semantic(); break;
    case "consolidation": await consolidation(); break;
    case "reader":
      await request({ prompt: "Reply with OK" });
      for (const n of [8, 128, 2048]) {
        const scores = await benchmarkMemory(prompt => request({ prompt }), n);
        console.log(JSON.stringify(scores.map(({ rankMs, firstTokenMs, ...score }) => ({
          ...score, firstTokenMedianMs: percentile(firstTokenMs, 0.5),
        }))));
      }
      break;
    default: throw new Error("Specify reader, semantic or consolidation");
  }
} finally {
  proc.stdin.end();
}
