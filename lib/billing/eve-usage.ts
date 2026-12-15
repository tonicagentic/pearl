// run_0, turn_0 and call_0 are local to one session. A retried run can
// produce several distinct usage facts, each replayed at its original slot.
export function turnReservation(sessionId: string, turnId: string) {
  return { sessionId, turnId, reservationId: `eve:${sessionId}:${turnId}` };
}

export function usageKey(
  sessionId: string,
  position: { line: number; index: number },
  data: { kind?: string; owner?: { callId?: string; runId?: string } },
) {
  if (data.kind === "delegated" || data.kind === "delegated-late" ||
      (data.owner?.callId && !data.owner.runId)) return null;
  return `model:${sessionId}:${position.line}:${position.index}`;
}
