import { list } from "@vercel/blob";
import { defineSandbox } from "eve/sandbox";
import { JustBashSandbox } from "eve/sandbox/just-bash";
import { isBinaryWorkspacePath } from "@/agent/lib/design-files";
import {
  readPrivateBlobBytes,
  readPrivateBlobText,
} from "@/lib/blob/private";
import {
  getChatIdByEveSessionId,
  listAgentFileSeeds,
} from "@/lib/db/queries";
import { artifactsPrefix, artifactSandboxPath } from "./lib/artifacts";

// In-process filesystem for drafts and notes. This does not start a Vercel
// Sandbox. Coding work belongs in the coder subagent's Vercel sandbox.
//
// just-bash keeps files for the session. Blob artifacts and legacy DB seeds
// are copied in when the session first opens so a new chat can read them.
export const environment = JustBashSandbox.environment();

export default defineSandbox(async ({ session }) => {
  const sandbox = await environment.open();
  const restored = new Map<string, Date>();

  try {
    const prefix = artifactsPrefix(session.auth.current);

    if (prefix) {
      const { blobs } = await list({ prefix });
      for (const blob of blobs) {
        const relative = blob.pathname.slice(prefix.length);
        restored.set(relative, blob.uploadedAt);
        const path = artifactSandboxPath(blob.pathname);

        if (!path) {
          continue;
        }

        if (isBinaryWorkspacePath(path)) {
          const bytes = await Promise.race([
            readPrivateBlobBytes(blob.pathname),
            new Promise<null>((resolve) => {
              setTimeout(() => resolve(null), 10_000);
            }),
          ]);

          if (bytes === null) {
            break;
          }

          await sandbox.writeBinaryFile({
            content: bytes,
            path,
          });
          continue;
        }

        const content = await Promise.race([
          readPrivateBlobText(blob.pathname),
          new Promise<null>((resolve) => {
            setTimeout(() => resolve(null), 10_000);
          }),
        ]);

        if (content === null) {
          break;
        }

        await sandbox.writeTextFile({
          content,
          path,
        });
      }
    }
  } catch {
    // The filesystem still starts; the agent can restore artifacts on demand
    // with restore_artifact.
  }

  try {
    const chatId = await getChatIdByEveSessionId(session.id);

    if (!chatId) {
      return sandbox;
    }

    const seeds = await listAgentFileSeeds(chatId);

    for (const seed of seeds) {
      const seedRelative = seed.path.replace(/^\/workspace\//, "");
      const blobAt = restored.get(seedRelative);

      if (blobAt && blobAt.getTime() >= seed.updatedAt.getTime()) {
        continue;
      }

      await sandbox.writeTextFile({
        path: seed.path,
        content: seed.content,
      });
    }
  } catch {
    // Filesystem still starts empty; the turn proceeds without re-seeded files.
  }

  return sandbox;
});
