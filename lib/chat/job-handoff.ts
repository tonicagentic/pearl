/**
 * Permissioned handoff contract between quick chat (interactive assistant) and
 * Jobs (full durable eve sessions).
 *
 * Flow:
 * 1. For autonomous work (cloud coding, Parallel monitors/automations, deep
 *    research, browser/desktop, irreversible external approvals), the assistant
 *    calls `propose_job_handoff` and asks the user's permission first.
 * 2. The user can either click "Start Job →" on the inline card OR confirm in
 *    chat (which invokes `start_eve_session` on the next turn).
 * 3. A durable chat row is created with `pendingUserMessage`, the quick chat
 *    keeps a persistent link (`/chat/<id>`), and the app navigates to the new
 *    eve session where the job starts automatically.
 */

export const QUICK_JOB_SPECIALISTS = [
  "coder",
  "researcher",
  "list-builder",
  "updates",
  "designer",
  "mail",
] as const;

export type QuickJobSpecialist = (typeof QUICK_JOB_SPECIALISTS)[number];

export type QuickJobHandoffProposal = {
  readonly title: string;
  readonly summary: string;
  /** Self-contained initial prompt passed to the new eve Job session. */
  readonly prompt: string;
  readonly specialist?: QuickJobSpecialist | null;
  readonly projectId?: string | null;
  readonly reason?: string | null;
};

export type QuickStartedSession = {
  readonly chatId: string;
  readonly href: string;
  readonly title: string;
  readonly specialist?: QuickJobSpecialist | null;
};

export function isQuickJobSpecialist(
  value: unknown,
): value is QuickJobSpecialist {
  return (
    typeof value === "string" &&
    (QUICK_JOB_SPECIALISTS as readonly string[]).includes(value)
  );
}

export function extractJobHandoffFromToolOutput(
  output: unknown,
): QuickJobHandoffProposal | null {
  if (!output || typeof output !== "object") return null;
  const rec = output as Record<string, unknown>;
  if (rec.status !== "proposal_ready" || !rec.handoff || typeof rec.handoff !== "object") {
    return null;
  }
  const h = rec.handoff as Record<string, unknown>;
  if (
    typeof h.title !== "string" ||
    typeof h.summary !== "string" ||
    typeof h.prompt !== "string"
  ) {
    return null;
  }
  return {
    title: h.title,
    summary: h.summary,
    prompt: h.prompt,
    specialist: isQuickJobSpecialist(h.specialist) ? h.specialist : null,
    projectId: typeof h.projectId === "string" ? h.projectId : null,
    reason: typeof h.reason === "string" ? h.reason : null,
  };
}

export function extractStartedSessionFromToolOutput(
  output: unknown,
): QuickStartedSession | null {
  if (!output || typeof output !== "object") return null;
  const rec = output as Record<string, unknown>;
  if (
    rec.status !== "started" ||
    typeof rec.chatId !== "string" ||
    typeof rec.href !== "string" ||
    typeof rec.title !== "string"
  ) {
    return null;
  }
  return {
    chatId: rec.chatId,
    href: rec.href,
    title: rec.title,
    specialist: isQuickJobSpecialist(rec.specialist) ? rec.specialist : null,
  };
}
