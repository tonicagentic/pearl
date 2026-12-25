import { createHash } from "node:crypto";
import type { Sandbox, SandboxMounts } from "@vercel/sandbox";

import { withFileLock } from "@/lib/agent/file-mutex";
import { assertCloudSandboxAccess } from "@/lib/billing/cloud-sandbox";
import { GitFailure } from "./git-errors.ts";
import {
  codeFolderDrive, codeRootDirectory, ProjectCodeError, type CodeManifest, type CodeSettings,
} from "./project-code-model.ts";
import { baselinePolicy, checkoutRepo } from "./workspace-git.ts";

type Scope = { userId: string; chatId: string };
export type CodeScope = Scope & { manifest: CodeManifest; settings: CodeSettings };

export function projectWorkspaceName(userId: string, chatId: string, projectId: string) {
  const suffix = createHash("sha256").update(JSON.stringify([userId, chatId, projectId])).digest("hex").slice(0, 40);
  return `pearl-project-code-${suffix}`;
}

function isMissing(error: unknown) {
  return (error as { response?: { status?: number } })?.response?.status === 404;
}

async function closeProjectVM(name: string, remove: boolean) {
  const { Sandbox } = await import("@vercel/sandbox");
  const { noteSandboxStopped } = await import("@/lib/billing/sandbox-meter");
  try {
    const vm = await Sandbox.get({ name, resume: false });
    if (remove) await vm.delete({ deleteOrphanSnapshots: true });
    else if (!["stopped", "failed", "aborted"].includes(vm.status)) await vm.stop();
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  await noteSandboxStopped({ sandboxId: name });
}

export async function closeProjectCodeWorkspace(scope: Scope, projectId: string, remove = false) {
  const name = projectWorkspaceName(scope.userId, scope.chatId, projectId);
  return withFileLock(name, () => closeProjectVM(name, remove));
}

/** Revalidate every selected root; raw commands can see all session roots. */
async function checkedScope(
  scope: Scope, expectedSessionId?: string, signal?: AbortSignal,
): Promise<CodeScope | null> {
  const { getChatCodeWorkspace, authorizeCodeManifest } = await import("@/lib/db/project-code");
  const row = await getChatCodeWorkspace(scope.userId, scope.chatId);
  if (expectedSessionId && row?.sessionId !== expectedSessionId) {
    throw new ProjectCodeError("This Code writer is no longer active.", 409);
  }
  if (!row?.manifest) return null;
  const { manifest } = row;
  try {
    if (row.projectId !== manifest.projectId || row.workMode !== "coder" || row.kind !== "chat") {
      throw new ProjectCodeError("This chat is no longer in its original Project Code workspace.", 403);
    }
    await assertCloudSandboxAccess(scope.userId);
    const settings = await authorizeCodeManifest(scope.userId, manifest, signal);
    return { ...scope, manifest, settings };
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status === 402 || status === 403 || status === 404) {
      // Preserve the dirty snapshot but never resume it while a grant is
      // missing. A pin that was removed and added back has a new grant id.
      await closeProjectVM(projectWorkspaceName(scope.userId, scope.chatId, manifest.projectId), false);
    }
    throw error;
  }
}

export async function readProjectCodeScope(scope: Scope, sessionId?: string, signal?: AbortSignal) {
  return checkedScope(scope, sessionId, signal);
}

const setup = `
set -eu
for tool in node git python3 flock; do command -v "$tool" >/dev/null; done
mkdir -p -- /vercel/sandbox/code
test ! -L /vercel/sandbox/code
if ! command -v pnpm >/dev/null; then
  flock /tmp/pearl-code-pnpm.lock bash -ec '
    if ! command -v pnpm >/dev/null; then
      if ! command -v corepack >/dev/null; then npm install -g corepack; fi
      corepack enable
      corepack prepare pnpm@latest --activate
    fi
  '
fi
`;
const checkRepo = `
set -eu
if [ ! -e "$1" ] && [ ! -L "$1" ]; then exit 10; fi
test ! -L "$1" && test -d "$1/.git" && test ! -L "$1/.git" || exit 11
git -C "$1" rev-parse --is-inside-work-tree >/dev/null
`;

export async function projectCodeWorkspace(
  scope: Scope, target: { rootId: string } | { repo: string }, signal?: AbortSignal, sessionId?: string,
) {
  // Read only identity to derive the lock. Authorization runs inside it.
  const { getChatCodeWorkspace, markProjectCodeProvisioned } = await import("@/lib/db/project-code");
  const row = await getChatCodeWorkspace(scope.userId, scope.chatId);
  if (sessionId && row?.sessionId !== sessionId) {
    throw new ProjectCodeError("This Code writer is no longer active.", 409);
  }
  if (!row?.manifest) return null;
  const name = projectWorkspaceName(scope.userId, scope.chatId, row.manifest.projectId);
  return withFileLock(name, async () => {
    signal?.throwIfAborted();
    const verified = await checkedScope(scope, sessionId, signal);
    if (!verified) throw new ProjectCodeError("Project Code session not found.", 404);
    const { manifest, settings } = verified;
    const root = manifest.roots.find(root => "rootId" in target ? root.id === target.rootId
      : root.kind === "repo" && root.repo === target.repo);
    if (!root) throw new ProjectCodeError("That root was not selected for this Code session.", 404);

    const { Drive, Sandbox } = await import("@vercel/sandbox");
    const { getSandboxSettings } = await import("@/lib/sandbox/store");
    const { noteSandboxOpened, noteSandboxStopped } = await import("@/lib/billing/sandbox-meter");
    const personal = await getSandboxSettings(scope.userId);
    const cap = Number.parseInt(process.env.PEARL_CODER_TIMEOUT_MAX_MINUTES ?? "45", 10) || 45;
    const timeout = Math.min(settings.cloudTimeoutMinutes ?? personal.coderTimeoutMinutes, Math.max(5, cap)) * 60_000;
    const vcpus = settings.cloudVcpus ?? personal.coderVcpus;
    const mounts: SandboxMounts = {};
    for (const folder of manifest.roots) {
      if (!manifest.provisioned && folder.kind === "folder") {
        const drive = codeFolderDrive(folder);
        await Drive.getOrCreate({ name: drive, signal });
        mounts[codeRootDirectory(folder)] = { drive, mode: "read-write" };
      }
    }
    let openedHere = false;
    const opened = async (vm: Sandbox) => {
      openedHere = true;
      try {
        await noteSandboxOpened({
          sandboxId: name, userId: scope.userId, label: "coder", vcpus: vm.vcpus ?? vcpus,
          billableUntil: vm.expiresAt ?? new Date(Date.now() + timeout),
        });
      } catch {
        await vm.stop().catch(() => {});
        throw new ProjectCodeError("Could not start Project Code metering.", 503);
      }
    };
    const onResume = async (vm: Sandbox) => {
      await noteSandboxStopped({ sandboxId: name });
      await opened(vm);
    };
    const lookup = { name, resume: true, signal, onResume };
    let sandbox: Sandbox;
    try {
      // The SDK's getOrCreate deletes a named sandbox if the snapshot is gone.
      // After the first successful attach, never replace the user's checkout.
      sandbox = manifest.provisioned ? await Sandbox.get(lookup) : await Sandbox.getOrCreate({
        ...lookup, persistent: true, keepLastSnapshots: { count: 1 },
        ports: [3000, 3001, 4000, 5173, 8080],
        networkPolicy: baselinePolicy(), timeout, resources: { vcpus }, mounts,
        onCreate: opened,
      });
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      if (manifest.provisioned && (status === 404 || status === 410)) {
        await noteSandboxStopped({ sandboxId: name }).catch(() => {});
        throw new ProjectCodeError(
          "This Cloud sandbox expired or its snapshot is unavailable. Start a new Code session. The old checkout was not replaced.",
          410,
        );
      }
      throw error;
    }
    try {
      const session = sandbox.currentSession();
      const policy = session.networkPolicy;
      if (policy === "allow-all" || (typeof policy === "object" && policy.allow &&
          !Array.isArray(policy.allow) && Object.values(policy.allow).some(rules => rules.length))) {
        await session.update({ networkPolicy: baselinePolicy() });
      }
      const prepared = await sandbox.runCommand({ cmd: "bash", args: ["-c", setup], timeoutMs: 120_000, signal });
      if (prepared.exitCode !== 0) throw new ProjectCodeError("Project Code tooling could not be prepared.", 503);
      for (const item of manifest.roots) {
        if (item.kind !== "repo") continue;
        const dir = codeRootDirectory(item);
        const result = await sandbox.runCommand({
          cmd: "bash", args: ["-c", checkRepo, "check-root", dir], signal, timeoutMs: 15_000,
        });
        if (result.exitCode === 10) {
          if (manifest.provisioned) {
            throw new ProjectCodeError("A checkout is missing. It was not replaced. Start a new Code session.", 409);
          }
          await checkoutRepo({ abortSignal: signal }, sandbox, item.repo, dir, scope.userId, item.ref);
        } else if (result.exitCode !== 0) {
          throw new ProjectCodeError("An existing checkout could not be opened. It was not overwritten.", 409);
        }
      }
      // A GitHub request or several clones can take time. Recheck grants
      // immediately before returning a sandbox handle to a caller.
      if (!await checkedScope(scope, sessionId, signal)) {
        await closeProjectVM(name, false);
        throw new ProjectCodeError("Project Code session not found.", 404);
      }
      if (!manifest.provisioned && !await markProjectCodeProvisioned(scope.userId, scope.chatId, manifest, sessionId)) {
        throw new ProjectCodeError("The Code session changed during setup. Reopen it and try again.", 409);
      }
      return { sandbox, dir: codeRootDirectory(root), root };
    } catch (error) {
      if (openedHere) await sandbox.stop().then(() => noteSandboxStopped({ sandboxId: name })).catch(() => {});
      if (error instanceof GitFailure) throw new ProjectCodeError(error.message, 503);
      throw error;
    }
  });
}
