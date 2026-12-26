import { defineHook, type HookContext } from "eve/hooks";
import { isChatArchiveEnabled } from "@/lib/chat/archive";
import type { SessionStreamEvent } from "eve/client";

async function capture(
  event: Pick<SessionStreamEvent, "type" | "data" | "scope">,
  ctx: Pick<HookContext<"session.ended">, "session" | "position" | "now">,
) {
  if (!isChatArchiveEnabled()) return;
  const principal = ctx.session.auth.initiator ?? ctx.session.auth.current;
  if (principal?.principalType !== "user" || !principal.principalId) return;
  try {
    const { captureChatArchiveFact, repairChatArchives } = await import("@/lib/db/chat-archive");
    const captured = await captureChatArchiveFact(event, ctx.session.id, principal.principalId, ctx.position, ctx.now);
    if (captured && (event.type === "turn.settled" || event.type === "session.ended")) {
      // Checkpoint during the live session as well as on its last hook:
      // a private stream may disappear immediately after workflow finish.
      const { sessions } = await import("eve/server");
      await repairChatArchives((id, startIndex, signal) =>
        sessions.attach(id).stream({ startIndex, signal, follow: false }), ctx.session.id);
    }
  } catch {
    // Saving history must not fail the agent turn; the registered session is
    // retried from its last committed repair cursor independently of clients.
    console.error("[chat-archive] capture failed", { type: event.type });
  }
}

export default defineHook({
  events: {
    "session.started": capture,
    "turn.started": capture,
    "session.ended": capture,
    "delivery.consumed": capture,
    "content.completed": capture,
    "turn.settled": capture,
    "call.requested": capture,
    "call.settled": capture,
    "interaction.opened": capture,
    "interaction.settled": capture,
  },
});
