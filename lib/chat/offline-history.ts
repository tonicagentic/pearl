import type { ChatListMode } from "./shared-client-types.ts";
import type { SpokenTurn } from "./spoken-turns.ts";

/** Display-only. Never use cached text to resume a session or prepare a send. */
export type HistoryRow = {
  id: string;
  title: string;
  updatedAt: string;
  projectId: string | null;
  builtinSpecialistKey: string | null;
  customAgentId: string | null;
  mode: ChatListMode;
  revision: string;
};

export type HistoryCursor = { id: string; source: number; position: number };
export type HistoryPage = { chats: HistoryRow[]; nextCursor: string | null };
export type TranscriptPage = {
  chunks: { id: string; turns: SpokenTurn[] }[];
  nextCursor: HistoryCursor | null;
};

export const HISTORY_PAGE_SIZE = 64;

/** Strip quick handoffs, connection prompts and any future wire-only fields. */
export function displayTurns(input: unknown): SpokenTurn[] {
  if (!Array.isArray(input)) return [];
  return input.flatMap((turn, index) => {
    if (
      (turn?.role !== "user" && turn?.role !== "assistant") ||
      typeof turn.text !== "string" || !turn.text.trim()
    ) return [];
    return [{
      id: typeof turn.id === "string" ? turn.id : `line:${index}`,
      role: turn.role,
      text: turn.text,
    }];
  });
}

/** Only the user's visible parts, imported lines, and finished reply text. */
export function historyEventTurns(event: unknown, position: number): SpokenTurn[] {
  const { type, data } = event as {
    type?: string;
    data?: { history?: unknown; parts?: unknown; kind?: string; phase?: string; value?: unknown; fallbackText?: unknown };
  } ?? {};
  if (!data) return [];
  const id = `event:${position}`;
  if (type === "content.completed" && data.kind === "text" &&
      (data.phase === "reply" || data.phase === undefined)) {
    return displayTurns([{ id, role: "assistant", text: data.value ?? data.fallbackText }]);
  }
  if (type !== "delivery.consumed") return [];
  const turns = displayTurns(data.history);
  const text = (Array.isArray(data.parts) ? data.parts : [])
    .filter((part) =>
      (part?.type === "text" || part?.kind === "text") && typeof part.text === "string" &&
      !/^\[(?:mobile-attachment:|Attached PDF:|Attached text file:|Pasted text\]\n)/.test(part.text),
    )
    .map((part) => part.text)
    .join("\n");
  if (text.trim()) turns.push({ id, role: "user", text });
  return turns;
}
