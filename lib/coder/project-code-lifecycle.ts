import { createHash } from "node:crypto";
import { withFileLock } from "@/lib/agent/file-mutex";

export function projectWorkspaceName(userId: string, chatId: string, projectId: string | null) {
  const suffix = createHash("sha256").update(JSON.stringify([userId, chatId, projectId])).digest("hex").slice(0, 40);
  return `pearl-project-code-${suffix}`;
}

export async function closeProjectVM(name: string, remove: boolean) {
  const { Sandbox } = await import("@vercel/sandbox");
  const { noteSandboxStopped } = await import("@/lib/billing/sandbox-meter");
  try {
    const vm = await Sandbox.get({ name, resume: false });
    if (remove) await vm.delete({ deleteOrphanSnapshots: true });
    else if (!["stopped", "failed", "aborted"].includes(vm.status)) await vm.stop();
  } catch (error) {
    if ((error as { response?: { status?: number } })?.response?.status !== 404) throw error;
  }
  await noteSandboxStopped({ sandboxId: name });
}

export async function closeProjectCodeWorkspace(
  scope: { userId: string; chatId: string }, projectId: string | null, remove = false,
) {
  const name = projectWorkspaceName(scope.userId, scope.chatId, projectId);
  return withFileLock(name, () => closeProjectVM(name, remove));
}
