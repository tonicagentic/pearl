import type { MemoryEntry } from "./file-document.ts";
import { chatRecallQuery } from "./chat-recall-query.ts";
import { privateFact } from "./facts.ts";

// Conservative approximation for mixed-language text, including punctuation.
// Don't truncate a fact halfway through a qualifier or a negation.
export function estimatedTokens(text: string) {
  return Math.max(Math.ceil(Buffer.byteLength(text) / 3), text.match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu)?.length ?? 0);
}

export function packLines(lines: readonly string[], budget: number) {
  const output: string[] = [];
  for (const line of new Set(lines)) {
    const cost = estimatedTokens(line) + 1;
    if (cost > budget) continue;
    output.push(line);
    budget -= cost;
    if (budget <= 0) break;
  }
  return output.join("\n");
}

const generic = new Set(["choose", "did", "use", "want", "need", "format", "file", "prefer", "preferences", "usual"]);
function terms(text: string) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(word =>
    word.length > 4 ? word.replace(/s$/, "") : word);
}

export function eligibleFacts(entries: readonly MemoryEntry[], projectId: string | null, now = Date.now()) {
  const active = entries.filter(e => (!e.projectId || e.projectId === projectId)
    && (!e.expiresAt || Date.parse(e.expiresAt) > now) && !privateFact(e.text));
  const overrides = new Set(active.filter(e => e.projectId && e.subject).map(e => e.subject!.toLowerCase()));
  return active.filter(e => e.projectId || !e.subject || !overrides.has(e.subject.toLowerCase()));
}

export function rankFacts(entries: readonly MemoryEntry[], query: string, projectId: string | null, now = Date.now()) {
  return rankVisible(eligibleFacts(entries, projectId, now), query, now);
}

function rankVisible(relevant: readonly MemoryEntry[], query: string, now: number) {
  const parsed = chatRecallQuery(query, new Date(now));
  if (!parsed) return [];
  const keywords = new Set(terms(parsed.terms.join(" ")));
  const anchor = parsed.entity && terms(parsed.entity)[0];
  const counts = new Map<string, number>();
  const candidates = relevant.flatMap(entry => {
    const tokens = new Set(terms(`${entry.subject ?? ""} ${entry.text}`));
    const matches = [...keywords].filter(word => tokens.has(word));
    for (const word of matches) counts.set(word, (counts.get(word) ?? 0) + 1);
    return matches.length ? [{ entry, matches }] : [];
  });
  const specificity = (word: string) => Math.log(1 + relevant.length / (1 + (counts.get(word) ?? 0)));
  return candidates.flatMap(({ entry, matches }) => {
    if (anchor && !generic.has(anchor) && !matches.includes(anchor)) return [];
    const informative = matches.some(w => !generic.has(w));
    if (!informative && matches.length < 2) return [];
    // As the store grows, common terms alone cease to be good evidence.
    if (relevant.length >= 64 && matches.length === 1 && keywords.size > 1 &&
        (counts.get(matches[0]) ?? 0) > relevant.length / 8) return [];
    const observed = entry.observedAt && Date.parse(entry.observedAt);
    const inRange = observed && parsed.range && observed >= +parsed.range.start && observed < +parsed.range.end;
    const score = matches.reduce((s, w) => s + specificity(w), 0)
      + (entry.projectId ? 2 : 0) + (inRange ? 2 : 0) + (entry.confirmedAt ? 0.5 : 0)
      + Math.min(0.5, (entry.evidence?.length ?? 0) / 10);
    return [{ entry, score }];
  }).sort((a, b) => b.score - a.score ||
    (b.entry.confirmedAt ?? "").localeCompare(a.entry.confirmedAt ?? "") ||
    b.entry.index - a.entry.index).map(row => row.entry);
}

export function factSections(entries: readonly MemoryEntry[], query: string, projectId: string | null,
  name?: string | null, headroom = 5000) {
  const visible = eligibleFacts(entries, projectId);
  const line = (e: MemoryEntry) => `${e.index}: ${e.text}${e.confirmedAt ? ` (confirmed ${e.confirmedAt.slice(0, 10)})` : ""}`;
  const core = packLines([
    ...(name ? [`Profile display name: ${JSON.stringify(name)}`] : []),
    ...visible.filter(e => e.pinned).map(line),
  ], Math.min(1000, headroom));
  const included = new Set(core.split("\n"));
  const ranked = rankVisible(visible, query, Date.now()).map(line).filter(s => !included.has(s));
  const facts = packLines(ranked.slice(0, 12), Math.min(1500, headroom - estimatedTokens(core)));
  return { core, facts };
}
