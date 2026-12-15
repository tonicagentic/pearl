import { readFile } from "node:fs/promises";
import path from "node:path";

import { defineDynamic, defineInstructions } from "eve/instructions";

import { BUILTIN_SPECIALIST_MARKER, CHAT_ID_MARKER } from "@/lib/agent-mode-context";
import { getBuiltinSpecialistPrefs } from "@/lib/builtin-specialists/prefs";
import { resolveActiveBuiltinSpecialist } from "@/lib/builtin-specialists/resolve-active";
import { readMarker } from "@/lib/custom-agents/resolve-active";

import { principalUserId } from "../lib/principal.ts";

/**
 * When the open chat is a built-in specialist session, inject that
 * specialist's standing instructions so the turn is framed as talking to
 * Coder / Researcher / … — not generic Pearl that might casually delegate.
 */
export default defineDynamic(async (ctx) => {
  const userId = principalUserId(ctx.session.auth.current);
  if (!userId) return null;
  const messages = await ctx.messages();
  const chatId = readMarker(messages, CHAT_ID_MARKER);
  const specialistKey = readMarker(messages, BUILTIN_SPECIALIST_MARKER);
  if (!chatId && !specialistKey) return null;
  const selection = await ctx.memo(
    [
      "builtin-specialist-instructions",
      userId,
      ctx.turn?.id ?? null,
      chatId,
      specialistKey,
    ],
    async () => {
      const specialist = await resolveActiveBuiltinSpecialist({
        userId,
        messages,
      });
      if (!specialist) return null;
      let body = "";
      try {
        body = await readFile(
          path.join(
            process.cwd(),
            "agent",
            "subagents",
            specialist.slug,
            "instructions.md",
          ),
          "utf8",
        );
      } catch {
        body = specialist.description;
      }
      const prefs = await getBuiltinSpecialistPrefs(userId, specialist.slug);
      return {
        slug: specialist.slug,
        label: specialist.label,
        body: body.trim(),
        userInstructions: prefs.instructions.trim(),
      };
    },
  );

  if (!selection) return null;

  const parts = [
    `## You are ${selection.label}`,
    "",
    `This thread is a durable ${selection.label} session. Speak and act as`,
    `${selection.label} for the whole conversation — not as generic Pearl`,
    "that only sometimes delegates.",
    "",
    "When the user asks who you are or what you do, answer briefly as this",
    "specialist.",
    "",
    "Prefer doing the work with the tools available to Pearl for this role.",
    `For heavy ${selection.label} work that needs the dedicated ${selection.slug}`,
    "subagent tool, call that tool rather than improvising a weaker path.",
    "",
    "## Specialist standing instructions",
    "",
    selection.body,
  ];

  if (selection.userInstructions) {
    parts.push(
      "",
      "## Your standing instructions from the user",
      "",
      selection.userInstructions,
    );
  }

  return defineInstructions({
    role: "system",
    content: parts.join("\n"),
  });
});
