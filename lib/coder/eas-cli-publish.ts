import { readUserConnectorSecret } from "@/lib/connections/credentials-store";
import { assertCloudSandboxAccess } from "@/lib/billing/cloud-sandbox";
import { scrubSecrets } from "@/lib/workbench/approvals";
import { GitFailure } from "./git-errors.ts";
import { CODE_REPO_DIR } from "./workspace.ts";
import { baselinePolicy, checkoutCommit } from "./workspace-git.ts";

const MARKER = "pearl-expo-token";

/** Publish one already-tested commit from a disposable VM. The token never enters the checkout. */
export async function publishWithEasCli(input: {
  readonly userId: string;
  readonly repo: string;
  readonly branch: string;
  readonly sha: string;
  readonly appDir: string;
  readonly channel: "preview" | "production";
  readonly publicEnv: readonly string[];
}): Promise<Record<string, unknown>> {
  await assertCloudSandboxAccess(input.userId);
  const fields = await readUserConnectorSecret(input.userId, "expo-publish");
  const token = fields?.accessToken?.trim();
  if (!token) {
    return {
      status: "needs_token",
      error: "Connect a limited Expo publishing token in Settings before using the EAS CLI fallback.",
    };
  }
  const { Sandbox } = await import("@vercel/sandbox");
  const sandbox = await Sandbox.create({
    timeout: 15 * 60 * 1000,
    networkPolicy: baselinePolicy(),
  });
  const signal = AbortSignal.timeout(14 * 60 * 1000);
  try {
    await checkoutCommit({ abortSignal: signal }, sandbox, input.repo, CODE_REPO_DIR, input.userId, input.branch, input.sha);
    const session = sandbox.currentSession();
    const networkPolicy = baselinePolicy();
    for (const host of ["api.expo.dev", "u.expo.dev"]) {
      networkPolicy.allow[host] = [{
        match: { headers: [{ key: { exact: "authorization" }, value: { exact: `Bearer ${MARKER}` } }] },
        transform: [{ headers: { authorization: `Bearer ${token}` } }],
      }];
    }
    await session.update({ networkPolicy });
    const cwd = `${CODE_REPO_DIR}/${input.appDir}`.replace(/\/$/, "");
    const install = await sandbox.runCommand({
      cmd: "bash", cwd, timeoutMs: 300_000, signal,
      args: ["-lc", "command -v node && command -v git && npm ci"],
    });
    if (install.exitCode !== 0) return { status: "error", error: "Could not install the app before publishing." };
    const env = Object.fromEntries(input.publicEnv.map((entry) => {
      const index = entry.indexOf("=");
      return [entry.slice(0, index), entry.slice(index + 1)];
    }));
    const result = await sandbox.runCommand({
      cmd: "npx", cwd, timeoutMs: 300_000, signal,
      args: ["eas-cli@latest", "update", "--channel", input.channel, "--environment", input.channel,
        "--message", `Publish ${input.sha.slice(0, 12)}`, "--non-interactive", "--json"],
      env: { ...env, EXPO_TOKEN: MARKER },
    });
    let output = scrubSecrets(`${await result.stdout()}\n${await result.stderr()}`).replaceAll(MARKER, "[redacted]");
    for (const value of Object.values(env)) if (value) output = output.replaceAll(value, "[redacted]");
    if (result.exitCode !== 0) return { status: "error", error: output.slice(-1200) || "EAS Update failed." };
    const group = output.match(/"group"\s*:\s*"([^"]+)"/)?.[1] ?? null;
    return { status: "published", channel: input.channel, sha: input.sha, groupId: group };
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof GitFailure) return { status: "error", error: error.message };
    return { status: "unknown", error: "The CLI publish did not return a result. Check Expo before trying again." };
  } finally {
    await sandbox.stop().catch(() => {});
  }
}
