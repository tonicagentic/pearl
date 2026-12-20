import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { readDriveFileContent } from "@/lib/agent/drive-api";
import { buildNotConnectedToolResult } from "@/lib/chat/connection-prompt";
import { connectedToolExport } from "../lib/connected-tools.ts";
import { resolveDriveToolToken } from "../lib/drive-tool-helpers.js";

const tool = defineTool({
  description:
    "Read metadata and text content of a Google Drive file by fileId (read-only). " +
    "Exports Google Docs, Sheets, and Slides as plain text or CSV. Extracts text from PDFs. " +
    "Audio files return metadata only; call transcribe_drive_audio to transcribe lyrics or speech.",
  inputSchema: z.object({
    fileId: z.string().min(1),
  }),
  async execute(input, ctx) {
    const auth = await resolveDriveToolToken(ctx.session.auth.current);
    if (!auth.ok) return buildNotConnectedToolResult("drive", auth.error);
    try {
      const result = await readDriveFileContent(auth.token, input.fileId);
      return { status: "ok", ...result };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not read Google Drive file.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (!process.env.DRIVE_CONNECTOR?.trim()) return null;
  return connectedToolExport("drive", tool)(ctx);
});
