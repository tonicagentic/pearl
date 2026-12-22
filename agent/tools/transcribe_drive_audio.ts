import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { transcribeDriveAudio } from "@/lib/agent/drive-transcribe";
import { buildNotConnectedToolResult } from "@/lib/chat/connection-prompt";
import { connectedToolExport } from "../lib/connected-tools.ts";
import { resolveDriveToolToken } from "../lib/drive-tool-helpers.js";

const tool = defineTool({
  description:
    "Transcribe a Google Drive audio file (song demo, voice memo, recording) to text. " +
    "This returns lyrics or speech, not a full mix or arrangement analysis. " +
    "The chat UI can play the file; call this when the user asks what is sung or said.",
  inputSchema: z.object({
    accountId: z
      .string()
      .nullish()
      .describe(
        "Google account id from list_google_accounts. Required when more than one Google account is connected; omit when there is only one.",
      ),
    fileId: z.string().min(1).describe("Drive file id of the audio file."),
  }),
  label: {
    start: () => "Transcribing Drive audio",
    complete: () => "Transcribed Drive audio",
  },
  async execute(input, ctx) {
    const auth = await resolveDriveToolToken(
      ctx.session.auth.current,
      input.accountId,
    );
    if (!auth.ok) return buildNotConnectedToolResult("drive", auth.error);
    try {
      const result = await transcribeDriveAudio(
        auth.token,
        input.fileId,
        ctx.abortSignal,
      );
      return { status: "ok" as const, ...result };
    } catch (cause) {
      return {
        status: "error" as const,
        error:
          cause instanceof Error
            ? cause.message
            : "Could not transcribe Google Drive audio.",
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
