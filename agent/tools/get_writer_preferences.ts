import { list } from "@vercel/blob";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { readPrivateBlobText } from "@/lib/blob/private";
import { writerPreferencesKey } from "#lib/writer-preferences.js";

/**
 * Tool that loads the current writer's saved style preferences from Vercel Blob.
 *
 * @remarks
 * The Blob key is derived from the framework-resolved principal (`ctx.session.auth.current`),
 * never from model input, so a session can only ever read its own writer's preferences. Returns
 * `found: false` with empty `preferences` when the writer has none yet — that is a normal state,
 * not an error. Authorization resolves from the ambient Vercel OIDC credentials.
 */
export default defineTool({
  deferred: true,
  description:
    "Load this writer's saved style preferences (standing notes that personalize drafts on top " +
    "of the house style). Call it before drafting; returns empty when the writer has none yet.",
  /**
   * Read the current writer's preferences file.
   *
   * @param _input - No input.
   * @param ctx - Tool runtime context; supplies the resolved principal.
   * @returns `found` plus the `preferences` Markdown (empty when none), or an `error`.
   */
  async execute(_input, ctx) {
    const key = writerPreferencesKey(ctx.session.auth.current);
    if (!key) {
      return {
        error: "No signed-in writer to load preferences for.",
        found: false,
        preferences: "",
      };
    }
    try {
      const { blobs } = await list({ limit: 1, prefix: key });
      const blob = blobs.find((b) => b.pathname === key);
      if (!blob) {
        return { found: false, preferences: "" };
      }
      const preferences = await readPrivateBlobText(blob.pathname);
      if (preferences === null) {
        return {
          error: "Failed to read preferences from private storage.",
          found: false,
          preferences: "",
        };
      }
      return { found: true, preferences };
    } catch (error) {
      return {
        error:
          error instanceof Error ? error.message : "Failed to load preferences",
        found: false,
        preferences: "",
      };
    }
  },
  inputSchema: z.object({}),
  outputSchema: z.object({
    error: z.string().optional(),
    found: z.boolean(),
    preferences: z.string(),
  }),
});
