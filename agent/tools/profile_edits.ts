import { defineDynamic, defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { listProfileMemory, mutateProfileMemory } from "@/lib/memory/profile-document";
import { eligibleFacts } from "@/lib/memory/relevance";
import { memoryAccess, memoryCaller } from "../lib/memory-access.ts";
import { isEphemeralTurn, isPlanMode, planModeBlocked } from "../lib/turn-context.ts";

// profile__save_memory and profile__remove_memory belong to eve's profile
// slot. The profile editor adds in-place corrections without reallocating
// an index. Recheck the verified project at execution, not just discovery.

const unavailable = { status: "error", error: "Profile memory is unavailable in this chat." };
const tools = {
  list_memories: defineTool({
    deferred: true,
    availableInSubagents: false,
    description: "List current saved Pearl profile memories and their permanent indices for recall or correction. Not custom-agent memory.",
    inputSchema: z.object({ offset: z.number().int().nonnegative().optional() }),
    async execute({ offset = 0 }, ctx) {
      if (isEphemeralTurn()) return unavailable;
      const scope = await memoryAccess(ctx, ctx.messages);
      if (!scope) return unavailable;
      const { entries } = await listProfileMemory(scope.authMode, scope.userId);
      const visible = eligibleFacts(entries, scope.projectId);
      return { status: "ok", total: visible.length, entries: visible.slice(offset, offset + 25)
        .map(({ index, text, revision }) => ({ index, text, revision })) };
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
      if (isEphemeralTurn()) return unavailable;
      const scope = await memoryAccess(ctx, ctx.messages, true);
      if (!scope) return unavailable;
      const before = await listProfileMemory(scope.authMode, scope.userId);
      const current = eligibleFacts(before.entries, scope.projectId).find(e => e.index === input.index);
      if (!current) return unavailable;
      const { entries } = await mutateProfileMemory(scope.authMode, scope.userId, {
        type: "update", index: input.index, text: input.text,
        ...(current.revision !== undefined && { expectedRevision: current.revision }),
        ...(scope.chatId && { evidence: { chatId: scope.chatId, turnId: ctx.session.turn.id } }),
      });
      return { status: "ok", entry: entries.find(({ index }) => index === input.index) };
    },
  }),
};

export default defineDynamic((ctx) => memoryCaller(ctx) && !isEphemeralTurn() ? tools : null);
