import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";
import { workProfile } from "../lib/work-mode.ts";

const documentTool = defineTool({
  deferred: false,
  description: "Read the open file and selected passage. For explicit edits, supply a sequence of unique literal find/replace pairs against the latest draft. Use an empty find only for an empty file. Follow nextOffset to read longer files.",
  inputSchema: z.object({
    offset: z.number().int().min(0).max(202_000).default(0),
    edits: z.array(z.object({ find: z.string(), replace: z.string() })).max(64).optional(),
  }),
  async execute(input, ctx) {
    const profile = workProfile.get();
    const auth = ctx.session.auth.current;
    if (!profile?.fileTurnId || auth?.principalType !== "user" ||
        auth.principalId !== profile.userId || profile.turnId !== ctx.session.turn.id) {
      throw new Error("No active file conversation.");
    }
    if (input.edits?.length && profile.plan) throw new Error("Plan mode cannot edit the file.");
    const { workOnFile } = await import("@/lib/db/file-chat");
    return workOnFile(auth.principalId, ctx.session.id, profile.fileTurnId, input);
  },
});

export default defineDynamic(() => workProfile.get()?.fileTurnId ? documentTool : null);
