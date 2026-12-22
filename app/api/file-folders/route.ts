import { z } from "zod";
import { changeFileFolders, FileFolderError, listFileFolders } from "@/lib/db/file-folders";
import { validFolderName } from "@/lib/library/file-folders";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const folderId = z.string().uuid();
const parentId = folderId.nullable();
const name = z.string().trim().refine(validFolderName);
const changeSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), id: folderId, name, parentId }),
  z.object({ action: z.literal("rename"), id: folderId, name }),
  z.object({ action: z.literal("remove"), id: folderId }),
  z.object({
    action: z.literal("move"),
    kind: z.enum(["note", "artifact", "folder"]),
    id: z.string().min(1).max(1024).refine((id) => !id.includes("\0")),
    parentId,
  }),
]);

async function handle(request: Request) {
  const status = await getSetupStatus();
  if (!status.appReady || status.storageMode !== "database") {
    return Response.json({ error: "Storage unavailable." }, { status: 503 });
  }
  const viewer = await getServerViewer(status, request.headers);
  if (!viewer) return Response.json({ error: "Not signed in." }, { status: 401 });

  if (request.method === "POST") {
    const change = changeSchema.safeParse(await request.json().catch(() => null));
    if (!change.success) {
      return Response.json({ error: "Invalid folder change." }, { status: 400 });
    }
    try {
      await changeFileFolders(viewer.id, change.data);
    } catch (error) {
      if (error instanceof FileFolderError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      throw error;
    }
  }
  return Response.json(await listFileFolders(viewer.id), {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export { handle as GET, handle as POST };
