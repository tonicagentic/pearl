import { defineHook } from "eve/hooks";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";

import {
  appendChatEventForSession,
  isChatPresenceEventType,
} from "@/lib/db/queries";

/**
 * Mirror presence-relevant stream events into chat_event from the server so
 * Recents stays correct with zero mobile observers. A database trigger queues
 * silent pushes atomically. Visible alerts still go through mobile-push.
 */
export default defineHook({
  events: {
    async "interaction.opened"(event, ctx) {
      await mirrorPresenceEvent(event, ctx);
    },
    async "interaction.settled"(event, ctx) {
      await mirrorPresenceEvent(event, ctx);
    },
    async "turn.started"(event, ctx) {
      await mirrorPresenceEvent(event, ctx);
    },
    async "turn.paused"(event, ctx) {
      await mirrorPresenceEvent(event, ctx);
    },
    async "turn.settled"(event, ctx) {
      await mirrorPresenceEvent(event, ctx);
    },
    async "delivery.consumed"(event, ctx) {
      // turn.started already signals working. Imported entries, unlike
      // ordinary deliveries, need a persisted receipt even with no observer.
      if (event.data.history?.length) await mirrorPresenceEvent(event, ctx);
    },
    async "session.ended"(event, ctx) {
      await mirrorPresenceEvent(event, ctx);
    },
  },
});

async function mirrorPresenceEvent(
  event: { readonly type: string; readonly meta?: unknown; readonly data?: unknown },
  ctx: {
    readonly session: { readonly id: string };
    readonly position: { readonly index: number; readonly line?: number };
  },
): Promise<void> {
  try {
    if (!isChatPresenceEventType(event.type)) {
      return;
    }

    // Stamp stream position so UI hydrate (eve ≥27) can accept these rows when
    // they later appear in a full client flush. Presence queries still work
    // without it; getChat filters non-positioned events out of initialEvents.
    const line = ctx.position.line ?? ctx.position.index;
    const priorMeta =
      event.meta && typeof event.meta === "object"
        ? (event.meta as Record<string, unknown>)
        : {};
    const stamped = {
      ...event,
      meta: {
        ...priorMeta,
        position: {
          index: ctx.position.index,
          line,
        },
      },
    };

    // position.index is the slot inside one stream line (0, 1, …), not a
    // chat_event key. The mobile client numbers rows 0…n. Writing the mirror
    // at index 0 upserts over the first transcript row and sorts a later
    // turn.paused ahead of every message, which makes eve drop the thread.
    const eventIndex = -(line * 32 + ctx.position.index + 1);
    if (event.type === "turn.started") {
      // One round trip before the model. Only a follow-up to a previously
      // quiet check reveals a hidden automation. A replay cannot bump recents.
      await db.execute(sql`
        with mirrored as (
          insert into chat_event (id, chat_id, event_index, event)
          select gen_random_uuid()::text, id, ${eventIndex}, ${JSON.stringify(stamped)}::jsonb
          from chat where eve_session->>'sessionId' = ${ctx.session.id}
          on conflict (chat_id, event_index) do nothing
          returning chat_id, created_at
        )
        update chat c set updated_at = now(), automation_hidden =
          c.automation_hidden and (c.quiet_checked_at is null or c.quiet_checked_at >= m.created_at)
        from mirrored m where c.id = m.chat_id
      `);
      return;
    }
    await appendChatEventForSession({
      sessionId: ctx.session.id,
      event: stamped as Parameters<typeof appendChatEventForSession>[0]["event"],
      eventIndex,
      bumpUpdatedAt: true,
    });
  } catch (error) {
    console.error("[chat-event-mirror]", event.type, error);
  }
}
