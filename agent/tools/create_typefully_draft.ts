import { defineDynamic, defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { createTypefullyDraft } from "@/lib/agent/typefully-api";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";
import {
  resolveVaultToolCredentials,
  userHasVaultCredential,
} from "../lib/vault-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "Create a new draft (and optionally schedule it) in the user's Typefully account. Always asks for user approval first.",
  inputSchema: z.object({
    content: z
      .string()
      .min(1)
      .max(10_000)
      .describe("Post or thread content (separate tweets with 4 newlines)."),
    scheduleDate: z
      .string()
      .nullish()
      .describe(
        "Optional ISO-8601 timestamp or 'next-free-slot' to schedule immediately.",
      ),
    threadify: z
      .boolean()
      .optional()
      .describe("Automatically split long text into a thread."),
  }),
  approval: {
    request: always(),
    prompt: ({ input }) =>
      `Create Typefully draft${input.scheduleDate ? ` (schedule: ${input.scheduleDate})` : ""}?\n${input.content.slice(0, 220)}`,
  },
  async execute(input, ctx) {
    if (isPlanMode()) return planModeBlocked("create_typefully_draft");
    const auth = await resolveVaultToolCredentials(
      "typefully",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const draft = await createTypefullyDraft(auth.fields.apiKey!, {
        content: input.content,
        scheduleDate: input.scheduleDate,
        threadify: input.threadify,
      });
      return { status: "ok", draft };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not create Typefully draft.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  const connected = await userHasVaultCredential(
    "typefully",
    ctx.session.auth.current,
  );
  return connected ? tool : null;
});
