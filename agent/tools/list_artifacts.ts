import { defineTool } from "eve/tools";
import { z } from "zod";
import { artifactsPrefix } from "#lib/artifacts.js";
import { visibleArtifacts } from "@/lib/library/artifact-catalog";

/**
 * Tool that lists the current principal's durable artifacts in Vercel Blob.
 *
 * @remarks
 * Scoped entirely by the framework-resolved principal (`ctx.session.auth.current`),
 * never model input. Use it to see what work outlived earlier sessions before
 * restoring a file with `restore_artifact`.
 */
export default defineTool({
  deferred: true,
  description:
    "List this principal's durable artifacts (files synced from earlier " +
    "sessions). Returns each artifact's pathname, size, and upload date. Use " +
    "to find what exists before restoring one.",
  /**
   * List the principal's artifacts.
   *
   * @param input - Validated tool input.
   * @param ctx - Tool runtime context; supplies the resolved principal.
   * @returns The matching `artifacts` and `count`, or an empty list with an
   * `error` message on failure.
   */
  async execute({ limit }, ctx) {
    const principal = ctx.session.auth.current;
    if (!principal || !artifactsPrefix(principal)) {
      return {
        artifacts: [],
        count: 0,
        error: "No signed-in principal to list artifacts for.",
        hasMore: false,
      };
    }

    try {
      const max = limit ?? 1000;
      const items = await visibleArtifacts(principal.principalId, max);
      const blobs = items.slice(0, max);
      return {
        artifacts: blobs.map((blob) => ({
          pathname: blob.pathname,
          size: blob.size!,
          uploadedAt: blob.uploadedAt,
          url: `/api/artifacts/content?pathname=${encodeURIComponent(blob.pathname)}`,
        })),
        count: blobs.length,
        hasMore: items.length > max,
      };
    } catch (error) {
      return {
        artifacts: [],
        count: 0,
        error:
          error instanceof Error ? error.message : "Failed to list artifacts",
        hasMore: false,
      };
    }
  },
  inputSchema: z.object({
    limit: z
      .number()
      .int()
      .min(1)
      .max(1000)
      .optional()
      .describe("Maximum number of artifacts to return. Defaults to 1000."),
  }),
  outputSchema: z.object({
    artifacts: z.array(
      z.object({
        pathname: z.string(),
        size: z.number(),
        uploadedAt: z.string(),
        url: z.string(),
      })
    ),
    count: z.number(),
    error: z.string().optional(),
    hasMore: z.boolean(),
  }),
});
