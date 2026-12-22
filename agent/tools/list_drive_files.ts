import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listDriveFiles } from "@/lib/agent/drive-api";
import { buildNotConnectedToolResult } from "@/lib/chat/connection-prompt";
import { connectedToolExport } from "../lib/connected-tools.ts";
import { resolveDriveToolToken } from "../lib/drive-tool-helpers.js";

const tool = defineTool({
  description:
    "List recent files or search files in the signed-in user's Google Drive (read-only). " +
    "Pass folderId to list the children of a folder. Returns file names, IDs, MIME types, modified times, and links.",
  label: {
    start: () => "Searching Google Drive",
    complete: () => "Searched Google Drive",
  },
  inputSchema: z.object({
    accountId: z
      .string()
      .nullish()
      .describe(
        "Google account id from list_google_accounts. Required when more than one Google account is connected; omit when there is only one.",
      ),
    query: z
      .string()
      .nullish()
      .describe("Optional search text matching file name or content."),
    folderId: z
      .string()
      .nullish()
      .describe("Optional Drive folder id. When set, list files inside that folder."),
    maxResults: z.number().int().min(1).max(50).nullish(),
  }),
  async execute(input, ctx) {
    const auth = await resolveDriveToolToken(
      ctx.session.auth.current,
      input.accountId,
    );
    if (!auth.ok) return buildNotConnectedToolResult("drive", auth.error);
    try {
      const files = await listDriveFiles(auth.token, {
        query: input.query,
        folderId: input.folderId,
        maxResults: input.maxResults,
      });
      return { status: "ok", files };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list Google Drive files.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (
    !process.env.GOOGLE_WORKSPACE_CONNECTOR?.trim() &&
    !process.env.DRIVE_CONNECTOR?.trim()
  ) return null;
  return connectedToolExport("drive", tool)(ctx);
});
