import type { QuickConnectionPrompt } from "./connection-prompt.ts";
import type {
  QuickJobHandoffProposal,
  QuickStartedSession,
} from "./job-handoff.ts";

/** Original quick-path line, retained even after eve imports its text. */
export type QuickTurn = {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  /** Optional inline connect prompts surfaced by `status: "not_connected"` tools. */
  readonly connectionPrompts?: readonly QuickConnectionPrompt[];
  /** Optional permissioned Job handoff proposal surfaced by `propose_job_handoff`. */
  readonly jobHandoff?: QuickJobHandoffProposal;
  /** Optional newly started eve Job session link surfaced by `start_eve_session`. */
  readonly startedSession?: QuickStartedSession;
};

/** Stable ids for eve `history` and for hiding the overlay once imported. */
export function toQuickTurns(
  chatId: string,
  drafts: readonly {
    readonly role: "user" | "assistant";
    readonly text: string;
    readonly connectionPrompts?: readonly QuickConnectionPrompt[];
    readonly jobHandoff?: QuickJobHandoffProposal | null;
    readonly startedSession?: QuickStartedSession | null;
  }[],
  startIndex = 0,
): QuickTurn[] {
  const out: QuickTurn[] = [];
  let index = startIndex;
  for (const draft of drafts) {
    const text = draft.text.trim();
    if (!text) continue;
    out.push({
      id: `quick:${chatId}:${index}`,
      role: draft.role,
      text,
      ...(draft.connectionPrompts && draft.connectionPrompts.length > 0
        ? { connectionPrompts: [...draft.connectionPrompts] }
        : {}),
      ...(draft.jobHandoff ? { jobHandoff: draft.jobHandoff } : {}),
      ...(draft.startedSession ? { startedSession: draft.startedSession } : {}),
    });
    index += 1;
  }
  return out;
}

/** eve `history` entries — only role + text + id. */
export function quickTurnsAsHistory(
  turns: readonly QuickTurn[],
): Array<{ id: string; role: "user" | "assistant"; text: string }> {
  const seen = new Set<string>();
  return turns.flatMap((turn) => {
    if (
      !turn || typeof turn.id !== "string" || !turn.id.trim() || seen.has(turn.id) ||
      (turn.role !== "assistant" && turn.role !== "user") ||
      typeof turn.text !== "string" || !turn.text.trim()
    ) return [];
    seen.add(turn.id);
    return [{ id: turn.id, role: turn.role, text: turn.text }];
  });
}

/** Normalize a chat row's quickTurns jsonb into a typed list. */
export function quickTurnsFromRow(
  row: { readonly quickTurns: unknown } | undefined,
): QuickTurn[] {
  return Array.isArray(row?.quickTurns) ? (row.quickTurns as QuickTurn[]) : [];
}

/** Quick turns not yet present as imported eve messages. */
export function quickTurnsPendingImport(
  quick: readonly QuickTurn[],
  historyIds: ReadonlySet<string>,
): QuickTurn[] {
  return quick.filter((turn) => !historyIds.has(turn.id));
}
