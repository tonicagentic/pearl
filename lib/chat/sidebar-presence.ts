import { sql } from "drizzle-orm";
import type { SessionStreamEvent } from "eve/client";
import {
  CHAT_WORKING_STALE_MS,
  isChatTurnSettledEvent,
} from "@/lib/chat/events";
import { chatEvent } from "@/lib/db/schema";

const event = sql`${chatEvent.event}`;
const type = sql`${event} ->> 'type'`;
const data = sql`${event} -> 'data'`;
const previewKind = sql`coalesce(${data} -> 'kind', 'null'::jsonb) IN ('null', 'false', '0', '""', '"text"')`;
const previewText = sql`coalesce(nullif(${data} -> 'request' -> 'prompt', 'null'::jsonb), ${data} -> 'request' -> 'title')`;

// Keep only the fields read by chatPresence. JSON operators preserve the
// original types so legacy timestamps and interaction IDs fold as before.
export const sidebarPresenceEvent = sql<SessionStreamEvent>`jsonb_build_object(
  'type', ${type},
  'meta', jsonb_build_object('at', ${event} -> 'meta' -> 'at'),
  'data', jsonb_build_object('request', jsonb_build_object('kind', ${data} -> 'request' -> 'kind'))
    || CASE WHEN ${data} ? 'interactionId' THEN jsonb_build_object('interactionId', ${data} -> 'interactionId')
            ELSE '{}'::jsonb END
)`;

// Keep the same ranked candidates and JS text cleanup. Never select whole
// history, file parts, reasoning, tool results, or interaction payloads.
export const sidebarPreviewEvent = sql<SessionStreamEvent>`jsonb_build_object(
  'type', ${type},
  'data', CASE ${type}
    WHEN 'content.completed' THEN jsonb_build_object(
      'kind', ${data} -> 'kind',
      'value', CASE WHEN ${previewKind} AND jsonb_typeof(${data} -> 'value') = 'string'
        THEN ${data} -> 'value' END,
      'fallbackText', CASE WHEN ${previewKind} AND jsonb_typeof(${data} -> 'value') IS DISTINCT FROM 'string'
        AND jsonb_typeof(${data} -> 'fallbackText') = 'string' THEN ${data} -> 'fallbackText' END
    )
    WHEN 'delivery.consumed' THEN jsonb_build_object('parts', (
      SELECT jsonb_agg(jsonb_build_object('type', 'text', 'text', p.part -> 'text') ORDER BY p.ordinality)
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${data} -> 'parts') = 'array'
        THEN ${data} -> 'parts' ELSE '[]'::jsonb END)
        WITH ORDINALITY AS p(part, ordinality)
      WHERE p.part ->> 'type' = 'text' AND jsonb_typeof(p.part -> 'text') = 'string'
    ))
    WHEN 'interaction.opened' THEN jsonb_build_object('request', jsonb_build_object(
      'prompt', CASE WHEN jsonb_typeof(${previewText}) = 'string' THEN ${previewText} END
    ))
  END
)`;

export type SidebarPresenceClock = {
  readonly now: number;
  refreshAt: number;
};

/** Call only for a chat that chatPresence classified as working. */
export function sidebarWorkingRefreshAt(
  events: readonly SessionStreamEvent[],
  eventTimes: readonly Date[] | undefined,
): number {
  let latest = -Infinity;
  let open = false;
  for (const [index, event] of events.entries()) {
    if (isChatTurnSettledEvent(event)) {
      latest = -Infinity;
      open = false;
    } else {
      if (event.type === "turn.started" || event.type === "delivery.consumed") open = true;
      if (!open) continue;
      const metaAt = (event as { meta?: { at?: unknown } }).meta?.at;
      const at = typeof metaAt === "string" ? Date.parse(metaAt) : NaN;
      const time = Number.isFinite(at) ? at : eventTimes?.[index]?.getTime();
      if (time !== undefined && Number.isFinite(time)) latest = Math.max(latest, time);
    }
  }
  // chatPresence treats the exact 15-minute boundary as fresh.
  return Number.isFinite(latest) ? latest + CHAT_WORKING_STALE_MS + 1 : Infinity;
}
