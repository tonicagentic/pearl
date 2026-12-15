import type { SessionFrame, ToolContext } from "eve/tools";
import { CHAT_ID_MARKER } from "@/lib/agent-mode-context";
import { readMarker } from "@/lib/custom-agents/resolve-active";
import { resolveRecallChat } from "@/lib/memory/chat-recall";
import { profileCaller, profileOwner } from "./user-profile.ts";
import { readTurnClientIntent } from "./turn-context.ts";

type Frame = Pick<SessionFrame, "session" | "conversation">;

export function memoryCaller(ctx: Frame) {
  const current = ctx.session.auth.current;
  if (ctx.session.parent || ctx.session.schedule || ctx.conversation?.space?.type === "shared"
      || ctx.conversation?.audience === "public") return null;
  if (current?.principalType === "local-dev" && !process.env.VERCEL) {
    return { authMode: "local-dev", userId: current.principalId };
  }
  const user = profileCaller(ctx);
  return user ? { authMode: user.authenticator === "password" ? "password" : "email", userId: user.principalId } : null;
}

export async function memoryAccess(ctx: Frame, messages: ToolContext["messages"], write = false) {
  const caller = memoryCaller(ctx);
  const intent = readTurnClientIntent(messages);
  if (!caller || intent.ephemeral || (write && intent.mode === "plan")) return null;
  if (caller.authMode === "local-dev") return { ...caller, projectId: null, chatId: ctx.session.id };
  const [owner, chat] = await Promise.all([
    profileOwner(ctx, messages, write),
    resolveRecallChat(caller.userId, ctx.session.id, readMarker(messages, CHAT_ID_MARKER) ?? undefined),
  ]);
  if (!owner || !chat || (intent.projectId && intent.projectId !== chat.projectId)) return null;
  return { ...caller, ...chat };
}
