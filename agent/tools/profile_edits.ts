import { defineDynamic, defineTool, type SessionFrame } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { listProfileMemory, mutateProfileMemory } from "@/lib/memory/profile-document";
import { isEphemeralTurn, isPlanMode, planModeBlocked } from "../lib/turn-context.ts";

// profile__save_memory and profile__remove_memory belong to eve's profile
// slot. The profile editor adds in-place corrections without reallocating
// an index. Never point the editor at Blob when eve dev is using RAM.
function profileScope(ctx: Pick<SessionFrame, "session" | "conversation">) {
  if (
    !process.env.VERCEL ||
    !(process.env.EVE_MEMORY_BLOB_STORE_ID?.trim() || process.env.EVE_MEMORY_BLOB_READ_WRITE_TOKEN?.trim()) ||
    ctx.session.parent || ctx.conversation?.space?.type === "shared" || isEphemeralTurn()
  ) return null;
  const user = ctx.session.auth.current;
  if (user?.principalType !== "user" || !user.principalId) return null;
  if (user.authenticator === "better-auth" && user.issuer === "better-auth") {
    return { authMode: "email", userId: user.principalId };
  }
  if (user.authenticator === "password" && user.issuer === "eve-chat-template") {
    return { authMode: "password", userId: user.principalId };
  }
  return null;
}

const unavailable = { status: "error", error: "Profile memory is unavailable in this chat." };
const tools = {
  list_memories: defineTool({
    deferred: true,
    availableInSubagents: false,
    description: "List current saved Pearl profile memories and their permanent indices for recall or correction. Not custom-agent memory.",
    inputSchema: z.object({}),
    async execute(_, ctx) {
      const scope = profileScope(ctx);
      if (!scope) return unavailable;
      const { entries } = await listProfileMemory(scope.authMode, scope.userId);
      return { status: "ok", entries };
    },
  }),
  update_memory: defineTool({
    deferred: true,
    availableInSubagents: false,
    description: "Correct an existing Pearl profile memory by index from list_memories when the user wants a saved fact replaced. Do not append a second, conflicting memory.",
    inputSchema: z.object({ index: z.number().int().nonnegative(), text: z.string().trim().min(1).max(2000) }),
    approval: {
      request: always(),
      prompt: ({ input }) => `Replace saved memory ${input.index} with this?\n${input.text}`,
    },
    async execute(input, ctx) {
      if (isPlanMode()) return planModeBlocked("update_memory");
      const scope = profileScope(ctx);
      if (!scope) return unavailable;
      const { entries } = await mutateProfileMemory(scope.authMode, scope.userId, {
        type: "update", index: input.index, text: input.text,
      });
      return { status: "ok", entry: entries.find(({ index }) => index === input.index) };
    },
  }),
};

export default defineDynamic((ctx) => profileScope(ctx) ? tools : null);
