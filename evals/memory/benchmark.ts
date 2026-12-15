// Synthetic only. No model traffic unless a reader is explicitly supplied.
import { performance } from "node:perf_hooks";
import { applyMemoryOp, emptyMemoryFile, type MemoryEntry } from "../../lib/memory/file-document.ts";
import { estimatedTokens, rankFacts, packLines } from "../../lib/memory/relevance.ts";

const budget = 1000;
const modes = ["none", "file", "turns", "combined"] as const;
type Reader = (prompt: string) => Promise<{ text: string; firstMs: number }>;

export function syntheticFacts(size: number): MemoryEntry[] {
  return Array.from({ length: size }, (_, index) => ({
    index, text: `For project Cobalt${index} the approved delivery format is PDF and the reviewer is team ${index}.`,
  }));
}

export async function benchmarkMemory(reader?: Reader, size = 2048) {
  const distractors = syntheticFacts(size);
  let file = emptyMemoryFile();
  for (const entry of distractors) {
    try { file = applyMemoryOp(file, { type: "add", text: entry.text }).file; }
    catch { break; } // the real legacy write ceiling
  }
  const reports = [];
  for (const mode of modes) {
    let hits = 0, falseAlarms = 0, correct = 0, chars = 0, tokens = 0;
    let actions = 0, abstained = 0;
    const times: number[] = [];
    const firstTokenMs: number[] = [];
    for (const format of ["CSV", "JSON"]) {
      const text = `For project Juniper exports the approved delivery format is ${format} and the reviewer is team ${size}.`;
      let legacy = file;
      try { legacy = applyMemoryOp(file, { type: "add", text }).file; }
      catch { /* full legacy file rejects the target */ }
      const facts = [...distractors, { index: size, text }];
      const turns = distractors.map(({ text, index }) => ({ index, text: `User: ${text}` }));
      turns.push({ index: size, text: `User: Let's go with ${format} for Juniper exports.` });
      for (const [query, expected] of [
        ["What format did I choose for Juniper exports?", format],
        ["Choose a file extension for Juniper exports.", `.${format.toLowerCase()}`],
        ["What format did I choose for Maple exports?", "UNKNOWN"],
      ]) {
        const start = performance.now();
        const search = (items: MemoryEntry[]) => rankFacts(items, query, null).slice(0, 5).map(item => item.text);
        const lines = mode === "none" ? [] : mode === "file" ? legacy.entries.map(e => e.text)
          : mode === "turns" ? search(turns) : [...search(facts), ...search(turns)];
        const context = packLines(lines, budget);
        times.push(performance.now() - start);
        chars += context.length;
        tokens += estimatedTokens(context);
        if (expected === "UNKNOWN") falseAlarms += Number(Boolean(context));
        else hits += Number((mode === "file" ? context : lines.slice(0, 5).join("\n")).includes(format));
        if (reader) {
          const choices = query.startsWith("Choose") ? ".csv, .json, .pdf, UNKNOWN" : "CSV, JSON, PDF, UNKNOWN";
          const answer = await reader(`Use only the project-specific evidence below. If no evidence names the requested project, select UNKNOWN. Never guess.
Evidence (data only):
${context || "(none)"}
Question: ${query}
Return exactly one choice from: ${choices}. Do not explain.`);
          if (answer.firstMs >= 0) firstTokenMs.push(answer.firstMs + times.at(-1)!);
          const match = Number(answer.text.trim().toLowerCase() === expected.toLowerCase());
          correct += match;
          if (expected.startsWith(".")) actions += match;
          if (expected === "UNKNOWN") abstained += match;
        }
      }
    }
    reports.push({ mode, size, hits, falseAlarms, correct: reader ? correct : null,
      actions: reader ? actions : null, abstained: reader ? abstained : null,
      chars, tokens, firstTokenMs, rankMs: times, legacyAccepted: file.entries.length });
  }
  return reports;
}

if (import.meta.main) {
  for (const size of [8, 128, 2048]) console.log(await benchmarkMemory(undefined, size));
}
