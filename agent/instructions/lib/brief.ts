// Optional indexes only. A missed cue must never gate memory, project
// instructions, tools, confirmations, or the user's actual message history.
export function briefTopics(text: string) {
  const overview = /\b(?:catch me up|my (?:day|week)|daily brief|what needs (?:my )?attention|where am i across my work)\b/i.test(text);
  return {
    goals: overview || /\b(?:goals?|working (?:towards?|on)|my priorities)\b/i.test(text),
    issues: overview || /\b(?:open loops?|issues?|tasks?|to-?dos?|overdue)\b/i.test(text),
    profile: /\b(?:my (?:profile|name|home|residence|plan preferences)|where (?:do )?i live|near (?:me|home)|in my area|who am i)\b/i.test(text),
    wiki: /\b(?:wiki|my (?:setup|configuration|procedure|process)|how (?:do|did) (?:i|we) (?:set up|configure|run)|how (?:is|are) my)\b/i.test(text),
    responsibilities: /\b(?:responsibilit(?:y|ies)|routines?|prescriptions?|packing|airport|taxes|forget(?:ting)?|forgot|renew(?:ed|ing)?|last time i|did i (?:renew|file|pack)|checklist)\b/i.test(text),
    capabilities: /\b(?:capabilit(?:y|ies)|my skills|marketable|sell|offerings?|my offer|prospecting|leads?|icp|go.to.market|gtm|outreach|positioning)\b/i.test(text),
  };
}

// Bound optional indexes at whole-row boundaries. Never cut an ID, URL,
// standing instruction or conversation turn in half.
export function indexLines(
  rows: readonly string[],
  limit: number,
  more: string,
  charBudget = 1_500,
): string[] {
  const lines: string[] = [];
  for (const row of rows) {
    if (lines.length >= limit || row.length > charBudget) {
      lines.push(`… ${more}`);
      break;
    }
    lines.push(row);
    charBudget -= row.length + 1;
  }
  return lines;
}
