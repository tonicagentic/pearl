import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import type { SandboxSession } from "eve/sandbox";
import type { ToolContext } from "eve/tools";

import { withFileLock } from "@/lib/agent/file-mutex";
import { CODE_REPO_DIR, getCodeWorkspace } from "./workspace.ts";
import { baselinePolicy } from "./workspace-git.ts";

/** Keep shipping commands and file reads in the same checkout as edits and tests. */
export async function shippingWorkspace(
  ctx: ToolContext,
  repo: string,
  workingDirectory?: string | null,
) {
  const cwd = posix.resolve(CODE_REPO_DIR, workingDirectory?.trim() || ".");
  if (cwd !== CODE_REPO_DIR && !cwd.startsWith(`${CODE_REPO_DIR}/`)) {
    throw new Error("The app directory must be inside the checkout.");
  }
  const sandbox = await getCodeWorkspace(ctx, repo);
  const signal = ctx.abortSignal;
  if (cwd !== CODE_REPO_DIR) {
    const real = await sandbox.runCommand({ cmd: "realpath", args: ["-e", "--", cwd], signal });
    if (real.exitCode !== 0 || (await real.stdout()).trimEnd() !== cwd) {
      throw new Error("Use an existing, non-symlinked app directory in the checkout.");
    }
  }

  const run: SandboxSession["run"] = async ({ command, env }) => {
    try {
      const result = await sandbox.runCommand({
        cmd: "bash", args: ["-c", command], env, cwd, signal, timeoutMs: 180_000,
      });
      return {
        exitCode: result.exitCode,
        stdout: await result.stdout(),
        stderr: await result.stderr(),
      };
    } catch {
      // SDK errors can include the command request, including per-process env.
      signal.throwIfAborted();
      throw new Error("Code workspace command failed or timed out.");
    }
  };
  return {
    sandbox,
    cwd,
    run,
    domain: (port: number) => sandbox.domain(port),
    async startDevServer(script: string, port: number) {
      // Reject unpublished ports before starting a long-lived process.
      sandbox.domain(port);
      const server = await sandbox.runCommand({
        cmd: "pnpm", args: ["run", script], cwd, signal, detached: true,
        env: { PORT: String(port), HOST: "0.0.0.0" },
      });
      try {
        const ready = await run({
          command: `curl --silent --retry 10 --retry-delay 1 --retry-connrefused --max-time 3 -o /dev/null http://127.0.0.1:${port}/`,
        });
        if (ready.exitCode !== 0) throw new Error(`Dev server did not respond on port ${port}.`);
      } catch (error) {
        await server.kill().catch(() => {});
        throw error;
      }
    },
    resolvePath: (path: string) => posix.resolve(CODE_REPO_DIR, path),
    async readTextFile({ path }: { path: string }) {
      const file = await sandbox.readFileToBuffer({ path, cwd: CODE_REPO_DIR }, { signal });
      return file?.toString("utf8") ?? null;
    },
  };
}

// The named workspace has pnpm but not the child sandbox's prepared vc wrapper.
// Install outside the checkout before granting access, and never use a repo's vc.
const CLI_VERSION = "59.16.0";
const CLI_DIR = `/opt/pearl-vercel-${CLI_VERSION}`;
const CLI = `${CLI_DIR}/node_modules/vercel/dist/vc.js`;

export async function submitWorkspaceDeploy(
  { sandbox, cwd }: Awaited<ReturnType<typeof shippingWorkspace>>,
  target: "preview" | "production",
  token: string,
  signal: AbortSignal,
) {
  // Same lock as checkout/push: only one credential policy can be live at once.
  return withFileLock(sandbox.name, async () => {
    const session = sandbox.currentSession();
    const install = await session.runCommand({
      cmd: "bash", cwd: "/", sudo: true, signal, timeoutMs: 120_000,
      args: ["-c", `test -f ${CLI} || npm install --prefix ${CLI_DIR} --ignore-scripts --no-audit --no-fund vercel@${CLI_VERSION}`],
    });
    if (install.exitCode !== 0) throw new Error("Could not prepare the Vercel CLI.");

    // Only requests bearing this invocation's placeholder receive the user's
    // grant. Never write a token to a command, file, or persistent VM policy.
    const marker = randomUUID();
    const networkPolicy = baselinePolicy();
    for (const host of ["api.vercel.com", "vercel.com"]) {
      networkPolicy.allow[host] = [{
        match: { headers: [{ key: { exact: "authorization" }, value: { exact: `Bearer ${marker}` } }] },
        transform: [{ headers: { authorization: `Bearer ${token}` } }],
      }];
    }
    try {
      await session.update({ networkPolicy }, { signal });
      const result = await session.runCommand({
        cmd: "node",
        args: [CLI, "deploy", "--yes", "--no-wait", ...(target === "production" ? ["--prod"] : [])],
        cwd, env: { VERCEL_TOKEN: marker }, signal, timeoutMs: 180_000,
      });
      if (result.exitCode !== 0) throw new Error("Deployment submission failed.");
      // stdout is the deployment URL; stderr also contains unrelated dashboard links.
      const url = new URL((await result.stdout()).trim());
      if (url.protocol !== "https:" || url.username || url.password) throw new Error("No deployment URL.");
      return url.origin;
    } catch {
      signal.throwIfAborted();
      throw new Error("Could not confirm Vercel submission. Check deployments before retrying.");
    } finally {
      try {
        await session.update({ networkPolicy: baselinePolicy() });
      } catch {
        await sandbox.stop().catch(() => {});
        throw new Error("Could not restore the Code network policy. Reopen the workspace.");
      }
    }
  });
}
