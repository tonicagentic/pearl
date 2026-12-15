import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { gatedToolExport } from "#lib/gated-tool.js";
import { resolveConnectionToolToken } from "../lib/oauth-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "Inspect a Figma file's pages, top-level frames, and comments by file key (read-only).",
  inputSchema: z.object({
    fileKey: z
      .string()
      .min(1)
      .describe("The Figma file key from figma.com/design/<fileKey>/..."),
    includeComments: z.boolean().nullish(),
  }),
  async execute(input, ctx) {
    const auth = await resolveConnectionToolToken(
      "figma",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const headers = { Authorization: `Bearer ${auth.token}` };
      const fileRes = await fetch(
        `https://api.figma.com/v1/files/${encodeURIComponent(input.fileKey)}?depth=2`,
        { headers, cache: "no-store" },
      );
      if (!fileRes.ok) {
        throw new Error(`Figma API failed (${fileRes.status}).`);
      }
      const file = (await fileRes.json()) as {
        name?: string;
        lastModified?: string;
        document?: {
          children?: {
            id?: string;
            name?: string;
            children?: { id?: string; name?: string; type?: string }[];
          }[];
        };
      };
      const pages = (file.document?.children ?? []).map((page) => ({
        id: page.id ?? "",
        name: page.name ?? "Page",
        frames: (page.children ?? []).slice(0, 30).map((f) => ({
          id: f.id ?? "",
          name: f.name ?? "",
          type: f.type ?? "",
        })),
      }));

      let comments: { id: string; message: string; author: string }[] | undefined;
      if (input.includeComments) {
        const comRes = await fetch(
          `https://api.figma.com/v1/files/${encodeURIComponent(input.fileKey)}/comments`,
          { headers, cache: "no-store" },
        );
        if (comRes.ok) {
          const comData = (await comRes.json()) as {
            comments?: {
              id?: string;
              message?: string;
              user?: { handle?: string };
            }[];
          };
          comments = (comData.comments ?? []).slice(0, 30).map((c) => ({
            id: c.id ?? "",
            message: c.message ?? "",
            author: c.user?.handle ?? "Unknown",
          }));
        }
      }

      return {
        status: "ok",
        name: file.name ?? "Untitled Figma file",
        lastModified: file.lastModified ?? null,
        pages,
        ...(comments ? { comments } : {}),
      };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not inspect Figma file.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (!process.env.FIGMA_CONNECTOR?.trim()) return null;
  return gatedToolExport("figma", tool)(ctx);
});
