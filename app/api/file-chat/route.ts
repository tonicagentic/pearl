import { z } from "zod";
import { beginFileTurn, completeFileTurn, fileHistory } from "@/lib/db/file-chat";
import { MutationConflict } from "@/lib/db/offline-mutations";
import { FileEditError } from "@/lib/library/file-edit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const file = z.object({ kind: z.enum(["note", "artifact"]), fileId: z.string().min(1).max(1024) });
const content = z.string().max(202_000);
const turnId = z.string().uuid();
const requestBody = z.discriminatedUnion("action", [
  file.extend({ action: z.literal("history") }),
  file.extend({
    action: z.literal("begin"), content, sessionId: z.string().min(1).max(512),
    message: z.string().trim().min(1).max(64_000), selection: content.optional(),
  }),
  file.extend({ action: z.literal("finish"), content, turnId, reply: z.string().min(1).max(200_000) }),
  file.extend({ action: z.literal("undo"), content, turnId }),
]);

export async function POST(request: Request) {
  const status = await getSetupStatus();
  if (!status.appReady || status.storageMode !== "database") {
    return Response.json({ error: "File chat requires database storage." }, { status: 503 });
  }
  const viewer = await getServerViewer(status, request.headers);
  if (!viewer) return Response.json({ error: "Sign in to chat." }, { status: 401 });
  const result = requestBody.safeParse(await request.json().catch(() => null));
  if (!result.success) return Response.json({ error: "Invalid file chat request." }, { status: 400 });
  const input = result.data;
  try {
    switch (input.action) {
      case "history":
        return Response.json({ turns: await fileHistory(viewer.id, input) });
      case "begin":
        return Response.json(await beginFileTurn(viewer.id, input, input));
      case "finish":
      case "undo":
        return Response.json(await completeFileTurn(viewer.id, input, input));
    }
  } catch (error) {
    if (error instanceof MutationConflict || error instanceof FileEditError) {
      return Response.json({ error: error.message }, { status: error instanceof FileEditError ? error.status : 409 });
    }
    throw error;
  }
}
