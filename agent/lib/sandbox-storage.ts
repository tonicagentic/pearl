import { get } from "@vercel/blob";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, isDatabaseConfigured } from "@/lib/db/client";
import { agentFile, chat } from "@/lib/db/schema";
import { isBinaryWorkspacePath } from "./design-files.ts";

// One bound chat, at most one matching file. A left join distinguishes an
// unbound session from a bound chat opening another chat's durable artifact.
async function lookupFile(userId: string, sessionId: string, path: string) {
  const [row] = await db
    .select({
      content: agentFile.content,
      updatedAt: agentFile.updatedAt,
      blobPathname: agentFile.blobPathname,
    })
    .from(chat)
    .leftJoin(
      agentFile,
      and(
        eq(agentFile.chatId, chat.id),
        inArray(agentFile.path, [path, path.slice("/workspace/".length)]),
      ),
    )
    .where(
      and(
        eq(chat.userId, userId),
        sql`${chat.eveSession} ->> 'sessionId' = ${sessionId}`,
      ),
    )
    .orderBy(desc(agentFile.updatedAt))
    .limit(1);
  if (!row) {
    throw new Error(
      "No chat linked to this user and session yet. Retry the file operation.",
    );
  }
  return row;
}

export async function loadWorkspaceFile(input: {
  sessionId: string | null;
  userId: string;
  path: string;
  key: string;
}): Promise<string | Uint8Array | null> {
  const { userId, sessionId, path, key } = input;
  const row = sessionId && isDatabaseConfigured()
    ? await lookupFile(userId, sessionId, path)
    : null;
  // Binary fallback rows hold an empty history marker, not a backup.
  const seed = !row?.blobPathname && !isBinaryWorkspacePath(path)
    ? row?.content ?? null
    : null;
  const hasBlobStore =
    process.env.BLOB_STORE_ID?.trim() || process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (hasBlobStore) {
    try {
      // Fetch bytes and their timestamp together, even for text. Never decode
      // binary data or trust a model-supplied (or legacy row's) Blob scope.
      const object = isDatabaseConfigured()
        ? await (await import("@/lib/library/artifact-catalog")).artifactObjectPath(userId, key)
        : key;
      const blob = object ? await get(object, {
        access: "private",
        useCache: false,
        abortSignal: AbortSignal.timeout(10_000),
      }) : null;
      if (blob?.statusCode === 200) {
        if (
          seed !== null &&
          row?.updatedAt &&
          row.updatedAt > blob.blob.uploadedAt
        ) {
          await blob.stream.cancel();
          return seed;
        }
        return new Uint8Array(await new Response(blob.stream).arrayBuffer());
      }
    } catch (error) {
      if (seed === null) throw error;
    }
  }
  // Don't let a missing primary or storage failure turn an overwrite into
  // an unchecked create in eve's write_file.
  if (row?.blobPathname) {
    throw new Error(
      `Stored file ${path} is unavailable. Retry before overwriting it.`,
    );
  }
  return seed;
}
