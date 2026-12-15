import { posix } from "node:path";
import type { SessionContext } from "eve/context";
import type { SandboxSession } from "eve/sandbox";
import { withFileLock } from "@/lib/agent/file-mutex";
import { artifactKey, artifactSandboxPath } from "./artifacts.ts";
import { isEphemeralTurn } from "./turn-context.ts";

type WorkspaceFile = {
  sandbox: SandboxSession;
  path: string;
  status: "local" | "present" | "restored" | "missing";
};

function isWorkspaceFile(path: string) {
  return (
    path.startsWith("/workspace/") &&
    !path.endsWith("/") &&
    !path.startsWith("/workspace/.eve/") &&
    path !== "/workspace/.eve"
  );
}

// Hold the same lock through hydration, eve's read stamp / overwrite check,
// and the actual mutation. Relative and absolute names must share a lock.
export async function withWorkspaceFile<T>(
  ctx: SessionContext,
  filePath: string,
  run: (file: WorkspaceFile) => Promise<T>,
  restoreFrom?: string,
): Promise<T> {
  const sandbox = await ctx.getSandbox();
  const path = posix.normalize(sandbox.resolvePath(filePath));
  const { session } = ctx;
  return withFileLock(`${session.id}:${path}`, async () => {
    const principal = session.auth.current;
    if (
      principal?.principalType !== "user" ||
      !principal.principalId ||
      session.parent ||
      isEphemeralTurn() ||
      /^\$HOME(?:\/|$)/.test(filePath) ||
      !isWorkspaceFile(path)
    ) {
      return run({ sandbox, path, status: "local" });
    }

    const key = artifactKey(principal, restoreFrom ?? path);
    const source = key && artifactSandboxPath(key);
    if (!key || !source || !isWorkspaceFile(source)) {
      return run({ sandbox, path, status: "local" });
    }

    if ((await sandbox.readBinaryFile({ path })) !== null) {
      return run({ sandbox, path, status: "present" });
    }
    const { loadWorkspaceFile } = await import("./sandbox-storage.ts");
    const content = await loadWorkspaceFile({
      // Password-mode chats live in the browser even if DATABASE_URL is set.
      sessionId: principal.authenticator === "password" ? null : session.id,
      userId: principal.principalId,
      path: restoreFrom ? source : path,
      key,
    });
    if (content === null) return run({ sandbox, path, status: "missing" });
    // Other sandbox writers (e.g. generated files) don't take the tool lock.
    if ((await sandbox.readBinaryFile({ path })) !== null) {
      return run({ sandbox, path, status: "present" });
    }
    if (typeof content === "string") {
      await sandbox.writeTextFile({ path, content });
    } else {
      await sandbox.writeBinaryFile({ path, content });
    }
    return run({ sandbox, path, status: "restored" });
  });
}

// eve's public tool contract also permits an async sequence of results.
export async function fileToolResult<T extends object>(
  result: T | AsyncIterable<T>,
): Promise<T> {
  if (!(Symbol.asyncIterator in result)) return result;
  let last: T | undefined;
  for await (const value of result) last = value;
  if (!last) throw new Error("File tool produced no result.");
  return last;
}
