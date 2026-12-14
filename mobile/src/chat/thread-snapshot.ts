import type { SessionStoreSnapshot } from "eve/client";
import { getLivePartText } from "../../../lib/chat/live-reply-text";

type DisplaySnapshot = Pick<SessionStoreSnapshot, "messages" | "events" | "agents" | "status" | "error">;

/** A mounted leaf already observes this exact text. Suppress only redundant
 * transcript renders, never the underlying store, persistence or lifecycle. */
function leafOnly(store: object, prev: DisplaySnapshot, next: DisplaySnapshot) {
  if (prev.status !== "busy" || next.status !== "busy" || prev.error || next.error ||
      (prev.agents !== next.agents && (Object.keys(prev.agents).length || Object.keys(next.agents).length)) ||
      next.messages.length !== prev.messages.length ||
      next.events.length <= prev.events.length ||
      next.events[prev.events.length - 1] !== prev.events.at(-1)) return false;

  const row = prev.messages.at(-1);
  const after = next.messages.at(-1);
  const turnId = row?.metadata?.turnId;
  const part = row?.parts.at(-1);
  const updated = after?.parts.at(-1);
  if (!turnId || row?.role !== "assistant" || after?.role !== "assistant" ||
      row.id !== after.id || after.metadata?.turnId !== turnId ||
      row.metadata?.status !== "streaming" || after.metadata?.status !== "streaming" ||
      row.parts.length !== after.parts.length ||
      part?.type !== "text" || updated?.type !== "text" || !part.id || part.id !== updated.id ||
      !/\S+\s/.test(part.text) || !updated.text.startsWith(part.text) ||
      getLivePartText(store, turnId, part.id) !== updated.text) return false;
  for (let i = prev.events.length; i < next.events.length; i++) {
    const event = next.events[i]!;
    if (event.type !== "content.delta" || event.data.partId !== part.id ||
        event.scope?.turnId !== turnId || (event.data.kind && event.data.kind !== "text")) return false;
  }
  return true;
}

/** Per-view selector. A tool, new part, reconnect, error or settlement always
 * brings the entire projection up to date in the same notification. */
export function createThreadSnapshotSelector<T extends DisplaySnapshot>(store: object) {
  let last: T | undefined;
  let visible: T;
  return (next: T): T => {
    if (last !== next) {
      if (!last || !leafOnly(store, last, next)) visible = next;
      last = next;
    }
    return visible;
  };
}
