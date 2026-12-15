import { detectPrivateClasses } from "../privacy/redact.ts";
import { MemoryInputError, normalizeMemoryText, type MemoryEntry, type MemoryOp } from "./file-document.ts";

export type FactOp = MemoryOp & {
  projectId?: string | null;
  evidence?: { chatId: string; turnId: string };
  subject?: string;
  expiresAt?: string;
  inferred?: boolean;
};

export type FactState = {
  version?: number;
  entries: MemoryEntry[];
  lastAllocatedIndex: number;
  historyEnabled: boolean;
  historySince: Date | null;
  excludedChats: string[];
  forgottenTurns?: string[];
};

export function identityText(text: string) {
  return /\b(?:my name(?:['’]s)?|(?:user(?:['’]s)?|display|full|first|last|preferred) name|call me|i go by|(?:user|they|he|she) (?:is named|goes by)|date of birth|birth ?date|birthday|dob|born (?:on|in)|primary residence|home city|(?:i live|user lives|lives|based) in|health notes|medical notes)\b/i.test(text)
    || /^(?:(?:the )?user(?:['’]s)? |my )?(?:name|nationality|weight|height|measurements|gender|eye colou?r|hair colou?r|skin tone|build|additional homes?|plan preferences)\s*(?:is\b|are\b|:)/i.test(text);
}

export function privateFact(text: string) {
  return identityText(text) || detectPrivateClasses(text).length > 0;
}

// Be deliberately conservative: negation, values, punctuation within terms and
// project scope can change the meaning even when two word sets overlap.
function canonical(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/[.!]+$/, "")
    .replace(/^(?:the user |user |i )?(?:prefer|prefers) /, "prefer ")
    .replace(/\b(?:brief|concise)\b/g, "short")
    .replace(/\bwith no\b/g, "without")
    .replace(/\bsign-offs\b/g, "sign-off");
}

export function checkEvidence(text: string, userText: string) {
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  // A model can drop the label ("Riley" instead of "My name is Riley").
  // Exclude the source clause too, without losing an adjacent preference.
  const source = userText.split(/(?:[.!;]\s+|,?\s+and\s+(?=my |i ))/i)
    .filter(s => !privateFact(s) && !/\bmy \w+ (?:prefers?|likes?|loves?|hates?|wants?|said|says)\b/i.test(s))
    .join(" ");
  const input = new Set(words(canonical(source)));
  const claim = words(canonical(text)).filter(w => !/^(?:user|prefers?|their|they|the|is|a|an|to|for|with|and|has|i|my)$/.test(w));
  const negative = /\b(?:no|not|never|without|avoid|don['’]t|doesn['’]t)\b/i;
  if (!/\b(?:i (?:prefer|like|love|hate|use|avoid|always|never|usually)|my .{1,50} (?:is|are)|remember|save|always|never|please note)\b/i.test(source) ||
      /\b(?:forget|(?:do not|don['’]t|never) (?:save|remember|store)|hypothetical|pretend|imagine)\b|["“”`]/i.test(userText) ||
      negative.test(text) !== negative.test(source) ||
      !claim.length || claim.filter(w => input.has(w)).length < Math.ceil(claim.length * 0.8) ||
      claim.some(w => /\d/.test(w) && !input.has(w)) ||
      /\b(?:just this once|only today|for now|for this (?:turn|reply|message))\b/i.test(userText)) {
    throw new MemoryInputError("Ask for confirmation of the exact durable preference before saving.");
  }
}

export class MemoryConflict extends Error {}

export function changeFacts(state: FactState, op: FactOp, now = new Date()): {
  state: FactState; notice?: "duplicate" | "missing"; entry?: MemoryEntry;
} {
  const timestamp = now.toISOString();
  if (op.type === "history") return { state: { ...state, historyEnabled: op.enabled } };
  if (op.type === "clear") {
    if (op.expectedVersion !== undefined && state.version !== op.expectedVersion) throw new MemoryConflict();
    const turns = state.entries.flatMap(e => e.evidence?.map(v => v.turnId) ?? []);
    return { state: { ...state, entries: [], historySince: now, excludedChats: [],
      forgottenTurns: [...new Set([...(state.forgottenTurns ?? []), ...turns])] } };
  }
  const old = op.type === "add" ? undefined : state.entries.find(e => e.index === op.index);
  if (op.type !== "add") {
    if (!old) return { state, notice: "missing" };
    if ((op.expectedRevision !== undefined && old.revision !== op.expectedRevision) ||
        (op.type === "remove" && op.expectedSource !== undefined && old.source !== op.expectedSource)) {
      throw new MemoryConflict();
    }
  }
  const next = { ...state };
  // A corrected/forgotten fact must not immediately reappear via a chat hit.
  // Without provenance (legacy/manual entries) invalidate older history.
  if (old && (op.type === "remove" || op.type === "update")) {
    if (old.evidence?.length) {
      next.excludedChats = [...new Set([...state.excludedChats, ...old.evidence.map(e => e.chatId)])];
      next.forgottenTurns = [...new Set([...(state.forgottenTurns ?? []), ...old.evidence.map(e => e.turnId)])];
    } else if (!old.source?.startsWith("import:")) next.historySince = now;
  }
  if (op.type === "remove") {
    next.entries = state.entries.filter(e => e !== old);
    return { state: next };
  }
  let entry: MemoryEntry;
  if (op.type === "pin") {
    if (old!.pinned === op.pinned) return { state };
    entry = { ...old!, pinned: op.pinned, revision: (old!.revision ?? 0) + 1 };
  } else {
    const text = normalizeMemoryText(op.text);
    if (privateFact(text) || (op.subject && privateFact(op.subject))) throw new MemoryInputError("Use Profile for identity information. Do not save sensitive details or secrets in memory.");
    if (op.evidence && state.forgottenTurns?.includes(op.evidence.turnId)) {
      throw new MemoryInputError("This source was forgotten.");
    }
    const projectId = old?.projectId ?? op.projectId ?? null;
    const equivalent = state.entries.find(e => (e.projectId ?? null) === projectId && canonical(e.text) === canonical(text));
    if (equivalent) {
      if (old && equivalent !== old) throw new MemoryInputError("That memory is already saved.");
      const evidence = equivalent.evidence ?? [];
      if (op.type !== "add" || !op.evidence || evidence.some(x => x.turnId === op.evidence?.turnId && x.chatId === op.evidence.chatId)) {
        return { state, notice: "duplicate", entry: equivalent };
      }
      entry = { ...equivalent, evidence: [...evidence, op.evidence], confirmedAt: timestamp,
        revision: (equivalent.revision ?? 0) + 1, inferred: false };
      next.entries = state.entries.map(e => e === equivalent ? entry : e);
      return { state: next, notice: "duplicate", entry };
    }
    if (op.inferred) throw new MemoryInputError("Confirm inferred preferences with the user first.");
    if (!old && op.subject && state.entries.some(e => (e.projectId ?? null) === projectId &&
        e.subject?.toLowerCase() === op.subject?.toLowerCase())) {
      throw new MemoryInputError("A preference for this subject exists. Clarify or correct it with update_memory.");
    }
    entry = {
      index: old?.index ?? ++next.lastAllocatedIndex, text, projectId,
      source: op.type === "add" ? op.source ?? "manual" : "correction",
      pinned: old?.pinned ?? (op.type === "add" && !!op.pinned),
      revision: (old?.revision ?? 0) + 1, supersedesRevision: old?.revision,
      subject: op.subject ?? old?.subject, evidence: op.evidence ? [op.evidence] : [],
      observedAt: timestamp, confirmedAt: timestamp, inferred: false, expiresAt: op.expiresAt,
    };
  }
  next.entries = old ? state.entries.map(e => e === old ? entry : e) : [...state.entries, entry];
  return { state: next, entry };
}
