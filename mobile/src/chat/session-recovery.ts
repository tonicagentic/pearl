import type { SessionStoreSnapshot } from "eve/client";
import { activeTurn, session } from "eve/events";
import { isEveSessionInactive } from "../../../lib/chat/eve-session-recovery";
import { liveRequests } from "../message-projection";

/** An open turn can outlive its writer in the last committed view. */
export function inactiveWriter(snapshot: SessionStoreSnapshot) {
  if (!snapshot.session) return false;
  if (session(snapshot.view).status === "ended") return true;
  const error = snapshot.error;
  // resume() reconstructs recorded failures as Error with the code in name.
  return Boolean(error && (isEveSessionInactive(error) ||
    ["session_not_active", "session_expired", "session_stranded"].includes(error.name)));
}

/** Keep only reviewable intent. No response, request id or executable payload
 * belongs in another session, even when the original POST was rejected. */
export type InterruptedRequest = { readonly goalTitles: readonly string[] };

export function interruptedRequest(snapshot: SessionStoreSnapshot): InterruptedRequest | undefined {
  const requests = liveRequests(snapshot) ?? [];
  if (!requests.length && !activeTurn(snapshot.view)) return;
  const goalTitles: string[] = [];
  for (const { request, call } of requests) {
    if (request.kind !== "approval" || call?.name !== "create_goal") return { goalTitles: [] };
    const title = (call.input as { title?: unknown } | undefined)?.title;
    if (typeof title !== "string" || !title.trim()) return { goalTitles: [] };
    goalTitles.push(title.trim());
  }
  return { goalTitles };
}

/** The user reviews this text in the composer. A title match is a reason to
 * skip proposing a duplicate, not proof that a particular tool call succeeded. */
export function reviewDraft(request: InterruptedRequest, saved?: readonly { title: string }[]) {
  if (!request.goalTitles.length) {
    return "Review my last request and check what’s already done. Ask me again before taking any remaining actions.";
  }
  const key = (title: string) => title.trim().replace(/\s+/g, " ").toLowerCase();
  const seen = new Set(saved?.map(goal => key(goal.title)));
  const remaining = request.goalTitles.filter(title => {
    if (seen.has(key(title))) return false;
    seen.add(key(title));
    return true;
  });
  if (!remaining.length) return null;
  return `Check my existing goals first. Ask for fresh approval to save only missing goals from this list: ${JSON.stringify(remaining)}.`;
}
