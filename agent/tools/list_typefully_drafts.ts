import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listTypefullyDrafts } from "@/lib/agent/typefully-api";
import {
  resolveVaultToolCredentials,
  userHasVaultCredential,
} from "../lib/vault-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "List recently scheduled or published social drafts from the user's connected Typefully account.",
  inputSchema: z.object({
    kind: z
      .enum(["scheduled", "published"])
      .optional()
      .describe("Which drafts to list (default: scheduled)."),
  }),
  async execute(input, ctx) {
    const auth = await resolveVaultToolCredentials(
      "typefully",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const drafts = await listTypefullyDrafts(
        auth.fields.apiKey!,
        input.kind ?? "scheduled",
      );
      return { status: "ok", drafts };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list Typefully drafts.",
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
