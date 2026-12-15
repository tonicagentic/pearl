import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { searchAppleMusicCatalog } from "@/lib/agent/apple-music-api";
import {
  resolveVaultToolCredentials,
  userHasVaultCredential,
} from "../lib/vault-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "Search songs and albums in the Apple Music catalog using the user's connected Apple Music developer token.",
  inputSchema: z.object({
    term: z.string().min(1).describe("Song, album, or artist search query."),
    storefront: z
      .string()
      .optional()
      .describe("Two-letter Apple Music storefront code (default: us)."),
    limit: z.number().int().min(1).max(20).optional(),
  }),
  async execute(input, ctx) {
    const auth = await resolveVaultToolCredentials(
      "apple-music",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const results = await searchAppleMusicCatalog(
        auth.fields.developerToken!,
        input.term,
        { storefront: input.storefront, limit: input.limit },
      );
      return { status: "ok", ...results };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not search Apple Music.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  const connected = await userHasVaultCredential(
    "apple-music",
    ctx.session.auth.current,
  );
  return connected ? tool : null;
});
