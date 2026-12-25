import { createHash } from "node:crypto";
import type { Sandbox } from "@vercel/sandbox";
import type { ToolContext } from "eve/tools";

import { assertCodeAccess } from "@/agent/lib/work-mode";
import { withFileLock } from "@/lib/agent/file-mutex";
import { assertCloudSandboxAccess } from "@/lib/billing/cloud-sandbox";
import { requireCoderUserId } from "@/lib/coder/principal";
import { coderTimeoutMs } from "@/lib/sandbox/settings";
import { baselinePolicy, checkoutRepo, repoSlug } from "./workspace-git.ts";
import { projectCodeWorkspace, readProjectCodeScope } from "./project-code-workspace.ts";

export const CODE_REPO_DIR = "/vercel/sandbox/repo";
const DEFAULT_MAX_CODER_TIMEOUT_MINUTES = 45;

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

// The prefix lets another worker close all of a session's repo meters without
// trusting model input, remembering SDK handles, or reopening a stopped VM.
function sessionPrefix(sessionId: string) {
  return `pearl-code-${digest(sessionId).slice(0, 20)}-`;
}

export function workspaceName(userId: string, sessionId: string, projectId: string | null, repo: string) {
  const scope = JSON.stringify([userId, sessionId, projectId, repoSlug.parse(repo)]);
  return sessionPrefix(sessionId) + digest(scope).slice(0, 30);
}

export async function verifyCodeWorkspaceOwner(ctx: ToolContext) {
  await assertCodeAccess(ctx, "github");
  const { session } = ctx;
  const auth = requireCoderUserId(session.auth.current);
  if ("error" in auth) throw new Error(auth.error);
  await assertCloudSandboxAccess(auth.userId);
  if (session.parent || !session.id || ctx.conversation?.space?.type === "shared") {
    throw new Error("Use a private, signed-in chat for Code.");
  }
  const { getChatLinkByEveSessionId } = await import("@/lib/db/queries");
  const chat = await getChatLinkByEveSessionId(session.id);
  if (!chat || chat.userId !== auth.userId) {
    throw new Error("No chat linked to this user and session.");
  }
  return { userId: auth.userId, sessionId: session.id, chatId: chat.id };
}

// Run on every attach so an interrupted initial setup is retryable. Never
// reset, pull or switch a resumed worktree: it may have uncommitted changes.
const prepare = `
set -eu
for tool in node git python3; do command -v "$tool" >/dev/null; done
if ! command -v pnpm >/dev/null; then
  if ! command -v corepack >/dev/null; then npm install -g corepack; fi
  corepack enable
  corepack prepare pnpm@latest --activate
fi
if [ ! -e "$1" ] && [ ! -L "$1" ]; then exit 10; fi
test ! -L "$1" && test -d "$1/.git" && test ! -L "$1/.git" || exit 11
git -C "$1" rev-parse --is-inside-work-tree >/dev/null
`;

async function prepareCheckout(ctx: ToolContext, sandbox: Sandbox, slug: string, userId: string) {
  // A worker can disappear between installing and removing a credential
  // transform. Remove any leftover rules before running workspace code.
  const session = sandbox.currentSession();
  const policy = session.networkPolicy;
  if (policy === "allow-all" || (typeof policy === "object" && policy.allow &&
      !Array.isArray(policy.allow) && Object.values(policy.allow).some(rules => rules.length))) {
    await session.update({ networkPolicy: baselinePolicy() });
  }
  const check = await sandbox.runCommand({
    cmd: "bash", args: ["-c", prepare, "prepare", CODE_REPO_DIR],
    timeoutMs: 120_000, signal: ctx.abortSignal,
  });
  if (check.exitCode === 10) {
    await checkoutRepo(ctx, sandbox, slug, CODE_REPO_DIR, userId);
  } else if (check.exitCode !== 0) {
    throw new Error("Code workspace setup failed. The existing checkout was not overwritten.");
  }
}

function normalizeWorkspaceAttachError(error: unknown): Error {
  const message =
    error instanceof Error ? `${error.name} ${error.message}` : String(error);
  const text = message.toLowerCase();
  if (
    /sandbox template|template .* not available to this runtime|sandboxtemplatenotprovisionederror/.test(
      text,
    )
  ) {
    return new Error(
      "Code workspace template is unavailable on this deployment. Run `eve build` and redeploy, then retry.",
    );
  }
  return error instanceof Error ? error : new Error(String(error));
}

export async function getCodeWorkspace(ctx: ToolContext, repo: string): Promise<Sandbox> {
  return (await getCodeCheckout(ctx, repo)).sandbox;
}

export async function getCodeCheckout(ctx: ToolContext, repo: string) {
  const slug = repoSlug.parse(repo);
  const { userId, sessionId, chatId } = await verifyCodeWorkspaceOwner(ctx);
  const projectCode = await projectCodeWorkspace({ userId, chatId }, { repo: slug }, ctx.abortSignal, sessionId);
  if (projectCode) return projectCode;
  return { sandbox: await openLegacyWorkspace(ctx, userId, sessionId, chatId, slug), dir: CODE_REPO_DIR };
}

export async function codeScopeForTool(ctx: ToolContext, repo?: string) {
  const owner = await verifyCodeWorkspaceOwner(ctx);
  const scope = await readProjectCodeScope(owner, owner.sessionId, ctx.abortSignal);
  if (scope && repo && !scope.manifest.roots.some(root => root.kind === "repo" && root.repo === repo)) {
    throw new Error("That repository was not selected for this Code session.");
  }
  return { ...owner, scope };
}

async function openLegacyWorkspace(ctx: ToolContext, userId: string, sessionId: string, chatId: string, slug: string) {
  const { getChatProjectId } = await import("@/lib/db/projects");
  const projectId = await getChatProjectId(userId, chatId);
  const name = workspaceName(userId, sessionId, projectId, slug);
  return withFileLock(name, async () => {
    ctx.abortSignal?.throwIfAborted();
    const { Sandbox } = await import("@vercel/sandbox");
    const { getSandboxSettings } = await import("@/lib/sandbox/store");
    const { ensureProjectDrive, PROJECT_DRIVE_MOUNT } = await import("@/lib/project-drive");
    const { noteSandboxOpened, noteSandboxStopped } = await import("@/lib/billing/sandbox-meter");
    const settings = await getSandboxSettings(userId);
    await closeSiblingCodeWorkspaces(sessionId, name).catch(() => {});
    const drive = projectId ? await ensureProjectDrive({ userId, projectId }) : null;
    if (projectId && !drive) throw new Error("Could not open this project's Drive.");

    const timeout = Math.min(
      coderTimeoutMs(settings),
      maxCoderTimeoutMs(),
    );
    let openedHere = false;
    const opened = async (sandbox: Sandbox) => {
      openedHere = true;
      try {
        await noteSandboxOpened({
          sandboxId: name, userId, label: "coder", vcpus: sandbox.vcpus ?? settings.coderVcpus,
          billableUntil: sandbox.expiresAt ?? new Date(Date.now() + timeout),
        });
      } catch {
        await sandbox.stop().catch(() => {});
        throw new Error("Could not start Code workspace metering.");
      }
    };
    const sandbox = await Sandbox.getOrCreate({
      name,
      resume: true,
      persistent: true,
      keepLastSnapshots: { count: 1 },
      ports: [3000, 3001, 4000, 5173, 8080],
      networkPolicy: baselinePolicy(),
      timeout,
      resources: { vcpus: settings.coderVcpus },
      mounts: drive ? { [PROJECT_DRIVE_MOUNT]: { drive, mode: "read-write" } } : undefined,
      signal: ctx.abortSignal,
      onCreate: opened,
      onResume: async (vm) => {
        await noteSandboxStopped({ sandboxId: name });
        await opened(vm);
      },
    });
    try {
      await prepareCheckout(ctx, sandbox, slug, userId);
      return sandbox;
    } catch (error) {
      // Do not leave a new VM running for a failed checkout or missing grant.
      // A failed attach to an existing VM must not stop another active tool.
      if (openedHere) {
        await sandbox.stop().then(() => noteSandboxStopped({ sandboxId: name })).catch(() => {});
      }
      throw normalizeWorkspaceAttachError(error);
    }
  });
}

function maxCoderTimeoutMs(): number {
  const cap =
    Number.parseInt(
      process.env.PEARL_CODER_TIMEOUT_MAX_MINUTES ??
        `${DEFAULT_MAX_CODER_TIMEOUT_MINUTES}`,
      10,
    ) || DEFAULT_MAX_CODER_TIMEOUT_MINUTES;
  return Math.max(5, cap) * 60_000;
}

async function closeSiblingCodeWorkspaces(
  sessionId: string,
  keepName: string,
): Promise<void> {
  const { db, isDatabaseConfigured } = await import("@/lib/db/client");
  if (!isDatabaseConfigured()) return;
  const { like, and, ne } = await import("drizzle-orm");
  const { sandboxOpen } = await import("@/lib/db/schema");
  const prefix = sessionPrefix(sessionId);
  const siblings = await db
    .select({ name: sandboxOpen.sandboxId })
    .from(sandboxOpen)
    .where(
      and(
        like(sandboxOpen.sandboxId, `${prefix}%`),
        ne(sandboxOpen.sandboxId, keepName),
      ),
    );
  if (!siblings.length) return;
  const { Sandbox } = await import("@vercel/sandbox");
  const { noteSandboxStopped } = await import("@/lib/billing/sandbox-meter");
  await Promise.allSettled(
    siblings.map(async ({ name }) => {
      if (!name.startsWith(prefix)) return;
      try {
        const vm = await Sandbox.get({ name, resume: false });
        await vm.delete({ deleteOrphanSnapshots: true });
      } finally {
        await noteSandboxStopped({ sandboxId: name });
      }
    }),
  );
}

/** Use the durable meter index; ordinary chats should never call the Sandbox API. */
export async function closeCodeWorkspaces(sessionId: string) {
  const { db, isDatabaseConfigured } = await import("@/lib/db/client");
  if (!sessionId || !isDatabaseConfigured()) return;
  const { like } = await import("drizzle-orm");
  const { sandboxOpen } = await import("@/lib/db/schema");
  const prefix = sessionPrefix(sessionId);
  const rows = await db.select({ name: sandboxOpen.sandboxId })
    .from(sandboxOpen).where(like(sandboxOpen.sandboxId, `${prefix}%`));
  if (!rows.length) return;
  const { Sandbox } = await import("@vercel/sandbox");
  const { noteSandboxStopped } = await import("@/lib/billing/sandbox-meter");
  const results = await Promise.allSettled(rows.map(async ({ name }) => {
    if (!name.startsWith(prefix) || !/^[a-f0-9]{30}$/.test(name.slice(prefix.length))) return;
    try {
      const vm = await Sandbox.get({ name, resume: false });
      await vm.delete({ deleteOrphanSnapshots: true });
    } finally {
      await noteSandboxStopped({ sandboxId: name });
    }
  }));
  if (results.some(result => result.status === "rejected")) {
    throw new Error("Could not close all Code workspaces.");
  }
}
