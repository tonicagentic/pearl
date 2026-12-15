import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listAppleMusicPlaylists } from "@/lib/agent/apple-music-api";
import {
  resolveVaultToolCredentials,
  userHasVaultCredential,
} from "../lib/vault-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "List playlists in the user's personal Apple Music library (requires Music User Token).",
  inputSchema: z.object({
    limit: z.number().int().min(1).max(50).optional(),
  }),
  async execute(input, ctx) {
    const auth = await resolveVaultToolCredentials(
      "apple-music",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    if (!auth.fields.musicUserToken?.trim()) {
      return {
        status: "error",
        error:
          "Add your Apple Music User Token in Settings → Connections → Apple Music to access personal playlists.",
      };
    }
    try {
      const playlists = await listAppleMusicPlaylists(
        auth.fields.developerToken!,
        auth.fields.musicUserToken,
        input.limit,
      );
      return { status: "ok", playlists };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list Apple Music playlists.",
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
