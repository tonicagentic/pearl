import type { SessionStreamEvent } from "eve/client";
import type { SpokenTurn } from "./spoken-turns.ts";

export type ArchiveReference = {
  readonly name: string;
  readonly mediaType?: string;
  readonly attachmentId?: string;
};

/** Storage contract v1. Never copy a wire event, tool payload or interaction response into this type. */
export type ArchiveFact =
  | { kind: "message"; role: "user" | "assistant"; text: string; references: ArchiveReference[] }
  | { kind: "reply-part"; partId: string; text: string; references: ArchiveReference[] }
  | { kind: "turn"; outcome: string; reply: readonly string[] }
  | { kind: "tool"; callId: string; label: string }
  | { kind: "tool-outcome"; callId: string; outcome: string }
  | { kind: "approval"; interactionId: string }
  | { kind: "approval-outcome"; interactionId: string; outcome: string };

export type ArchiveWrite = {
  key: string;
  sessionId: string | null;
  line: number | null;
  slot: number | null;
  legacyIndex: number | null;
  occurredAt: string;
  turnId: string | null;
  fact: ArchiveFact;
};

export type ArchiveEntry = {
  id: string;
  occurredAt: string;
  turnId: string | null;
  legacyIndex?: number | null;
  fact: Extract<ArchiveFact, { kind: "message" | "tool" | "approval" }>;
  outcome?: string;
};

const isString = (value: unknown): value is string => typeof value === "string";
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const id = (value: unknown) => isString(value) && value.length > 0 && value.length <= 256 ? value : null;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function reference(value: unknown): ArchiveReference | null {
  const file = record(value);
  const provided = file.filename ?? file.name;
  const name = isString(provided) && provided.trim() ? provided : "Attachment";
  const mediaType = file.mediaType;
  return {
    name: name.replaceAll("\\", "/").split(/[?#]/, 1)[0]!.split("/").at(-1)!.slice(0, 256) || "Attachment",
    ...(isString(mediaType) && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(mediaType) ? { mediaType } : {}),
  };
}

function messageParts(parts: unknown) {
  const text: string[] = [];
  const references: ArchiveReference[] = [];
  for (const raw of Array.isArray(parts) ? parts : []) {
    const part = record(raw);
    if ((part.kind ?? part.type) === "file") {
      const file = reference(part);
      if (file) references.push(file);
    } else if ((part.kind ?? part.type) === "text" && isString(part.text)) {
      const value = part.text;
      if (/^\s*\[mobile-attachment:/i.test(value)) continue;
      if (/^\s*\[Pasted text\]\r?\n/i.test(value)) {
        references.push({ name: "Pasted text", mediaType: "text/plain" });
        continue;
      }
      const marker = /^\s*\[Attached (?:PDF|text file): ([^\r\n\]]+)/i.exec(value)?.[1];
      if (marker) {
        const candidate = /\battachment ([0-9a-f-]{36})\b/i.exec(marker)?.[1];
        const name = marker.split(/ — | \(\??\d* pages/)[0];
        const file = reference({ name });
        if (file) references.push({ ...file, ...(candidate && uuid.test(candidate) ? { attachmentId: candidate } : {}) });
        continue;
      }
      if (value.trim()) text.push(value);
    }
  }
  return { text: text.join("\n"), references };
}

/** Both live hooks and bounded stream repair use this allowlist. */
export function archiveEvent(
  event: Pick<SessionStreamEvent, "type" | "data" | "scope">,
  position: Omit<ArchiveWrite, "turnId" | "fact">,
): ArchiveWrite | null {
  const data = record(event.data);
  let turnId = id(data.turnId) ?? id(event.scope?.turnId);
  let fact: ArchiveFact;
  switch (event.type) {
    case "delivery.consumed": {
      const content = messageParts(data.parts);
      // Imported history is already stored by Pearl. It isn't a second send.
      if (!content.text && !content.references.length) return null;
      fact = { kind: "message", role: "user", ...content };
      break;
    }
    case "content.completed": {
      const partId = id(data.partId);
      if (data.interrupted || (data.phase !== "reply" && data.phase !== undefined)) return null;
      const text = data.kind === "text" && isString(data.value ?? data.fallbackText)
        ? String(data.value ?? data.fallbackText) : "";
      const file = data.kind === "file" ? reference(data.value) : null;
      if (!text.trim() && !file) return null;
      if ((!partId || !turnId) && position.legacyIndex !== null) {
        fact = { kind: "message", role: "assistant", text, references: file ? [file] : [] };
      } else {
        if (!partId || !turnId) return null;
        // This is a candidate until the settlement names the part as a reply.
        fact = { kind: "reply-part", partId, text, references: file ? [file] : [] };
      }
      break;
    }
    case "turn.settled":
      if (!turnId || !["completed", "failed", "cancelled"].includes(String(data.outcome))) return null;
      fact = {
        kind: "turn", outcome: String(data.outcome),
        reply: Array.isArray(data.reply) ? data.reply.filter(isString) : [],
      };
      break;
    case "call.requested": {
      const capability = record(data.capability);
      const callId = id(data.callId);
      if (!callId || capability.kind !== "tool" || capability.hidden) return null;
      const name = capability.name;
      const label = isString(name) && /^[a-zA-Z0-9_.:-]{1,100}$/.test(name) ? name : "Tool";
      fact = { kind: "tool", callId, label };
      break;
    }
    case "call.settled": {
      const callId = id(data.callId);
      if (!callId || !["completed", "failed", "rejected", "interrupted", "abandoned"].includes(String(data.outcome))) return null;
      fact = { kind: "tool-outcome", callId, outcome: String(data.outcome) };
      break;
    }
    case "interaction.opened": {
      const interactionId = id(data.interactionId);
      if (!interactionId || record(data.request).kind !== "approval") return null;
      turnId ??= id(record(data.subject).turnId);
      fact = { kind: "approval", interactionId };
      break;
    }
    case "interaction.settled": {
      const interactionId = id(data.interactionId);
      if (!interactionId || !["accepted", "declined", "invalid", "failed", "withdrawn", "interrupted", "abandoned", "expired"].includes(String(data.outcome))) return null;
      fact = { kind: "approval-outcome", interactionId, outcome: String(data.outcome) };
      break;
    }
    default:
      return null;
  }
  return { ...position, turnId, fact };
}

export function archiveSpokenTurns(entries: readonly ArchiveEntry[]): SpokenTurn[] {
  return entries.flatMap(({ id, legacyIndex, fact }) => fact.kind === "message" && (fact.text || fact.references.length)
    ? [{
      id: legacyIndex == null ? id : `event:${legacyIndex}`,
      role: fact.role,
      text: [fact.text, ...fact.references.map(file => `[Attachment: ${file.name}]`)].filter(Boolean).join("\n"),
    }]
    : []);
}

/** Capture can run dark before switching archive readers. */
export function isChatArchiveEnabled() {
  return process.env.PEARL_CHAT_ARCHIVE_SERVER === "1";
}

export function useChatArchiveReads() {
  return isChatArchiveEnabled() && process.env.PEARL_CHAT_ARCHIVE_READS === "1";
}
