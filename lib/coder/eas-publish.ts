import { getExpoUserToken, getGithubUserToken } from "@/lib/connections/tokens";
import { inspectRepoFiles } from "./repo-inspection.ts";
import { claimRelease, saveRelease } from "./release-store.ts";
import { updateWorkflow, validateOtaRelease, workflowDispatchBody } from "./eas-release.ts";
import { publishWithEasCli } from "./eas-cli-publish.ts";

type ReleaseInput = {
  readonly userId: string;
  readonly sessionId: string;
  readonly repo: string;
  readonly branch: string;
  readonly sha: string;
  readonly appDir: string;
  readonly channel: "preview" | "production";
  readonly appId: string;
  readonly buildId: string;
  readonly method: "workflow" | "cli";
  readonly retry?: boolean;
};

async function githubText(token: string, repo: string, sha: string, path: string) {
  const response = await fetch(`https://api.github.com/repos/${repo}/contents/${path}?ref=${sha}`, {
    headers: {
      authorization: `Bearer ${token}`, accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
    },
  });
  if (!response.ok) return null;
  const file = await response.json() as { content?: string; encoding?: string };
  if (file.encoding !== "base64" || !file.content) return null;
  return Buffer.from(file.content, "base64").toString("utf8");
}

async function installedRuntime(token: string, appId: string, buildId: string) {
  const response = await fetch("https://api.expo.dev/graphql", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      query: `query($appId: String!, $buildId: ID!) {
        app { byId(appId: $appId) { build(buildId: $buildId) { runtimeVersion } } }
      }`,
      variables: { appId, buildId },
    }),
  });
  if (!response.ok) return null;
  const body = await response.json() as {
    data?: { app?: { byId?: { build?: { runtimeVersion?: string | null } | null } | null } };
  };
  return body.data?.app?.byId?.build?.runtimeVersion ?? null;
}

/** Validate one approved commit, then publish through the selected path exactly once. */
export async function startEasRelease(input: ReleaseInput) {
  const { getChatLinkByEveSessionId } = await import("@/lib/db/queries");
  const chat = await getChatLinkByEveSessionId(input.sessionId);
  if (!chat || chat.userId !== input.userId) {
    return { status: "error", error: "This release does not belong to the signed-in chat." };
  }
  const claim = await claimRelease({
    userId: input.userId, chatId: chat.id,
    dedupeKey: `${input.repo}:${input.sha}:${input.channel}:${input.method}`,
    retry: input.retry,
  });
  if (claim.action !== "start") {
    return {
      status: claim.record?.status ?? "blocked",
      error: "This commit was already submitted for this channel. Check the saved result before publishing again.",
      release: claim.record,
    };
  }
  const releaseId = claim.record?.id ?? null;
  const save = async (status: string, payload: Record<string, unknown>) => {
    if (releaseId) await saveRelease(releaseId, status, payload);
    return { status, releaseId, ...payload };
  };
  try {
    const [github, expo] = await Promise.all([
      getGithubUserToken(input.userId), getExpoUserToken(input.userId),
    ]);
    const [appJson, easJson, workflow] = await Promise.all([
      githubText(github, input.repo, input.sha, `${input.appDir}/app.json`),
      githubText(github, input.repo, input.sha, `${input.appDir}/eas.json`),
      githubText(github, input.repo, input.sha, `${input.appDir}/.eas/workflows/publish-${input.channel}.yml`),
    ]);
    const inspected = inspectRepoFiles({ appJson, easJson });
    const profileChannel = inspected.expo?.channels
      .find((item) => item.startsWith(`${input.channel}:`))
      ?.slice(input.channel.length + 1) ?? null;
    const runtime = await installedRuntime(expo, input.appId, input.buildId);
    const decision = validateOtaRelease({
      sourceSha: input.sha, approvedSha: input.sha, appVersion: inspected.expo?.version ?? null,
      runtimePolicy: inspected.expo?.runtimePolicy ?? null, installedRuntime: runtime,
      channel: input.channel, profileChannel,
      publicEnv: inspected.expo?.publicEnv ?? [],
    });
    if (!decision.ok) return save("failed", { error: decision.error });
    if (input.method === "cli") {
      const values = profileEnv(easJson, input.channel);
      const published = await publishWithEasCli({ ...input, publicEnv: values });
      const status = published.status === "published" ? "published"
        : published.status === "unknown" ? "unknown" : "failed";
      return save(status, published);
    }
    const file = updateWorkflow(input.channel);
    if (!workflow?.includes(`channel: ${input.channel}`)) {
      return save("needs_workflow", {
        error: "This commit has no reviewed Expo update workflow. Open a setup pull request, then publish again.",
        path: `${input.appDir}/.eas/workflows/${file.fileName}`,
        yaml: file.yaml,
      });
    }
    const response = await fetch("https://api.expo.dev/v2/workflows/dispatch", {
      method: "POST",
      headers: { authorization: `Bearer ${expo}`, "content-type": "application/json" },
      body: JSON.stringify(workflowDispatchBody({ appId: input.appId, sha: input.sha, fileName: file.fileName })),
    });
    if (response.status === 404) {
      return save("needs_workflow", { error: "Expo could not find that workflow at the approved commit." });
    }
    if (!response.ok) return save("failed", { error: "Expo did not accept the workflow." });
    const body = await response.json().catch(() => null) as { data?: { id?: string; url?: string } } | null;
    if (!body?.data?.id) return save("unknown", { error: "Expo did not return a workflow run. Check the dashboard before publishing again." });
    return save("running", { runId: body.data.id, url: body.data.url ?? null, sha: input.sha, channel: input.channel });
  } catch {
    return save("failed", { error: "Could not validate repository access. Reconnect GitHub and Expo, then retry." });
  }
}

function profileEnv(easJson: string | null, channel: string): string[] {
  if (!easJson) return [];
  try {
    const parsed = JSON.parse(easJson) as { build?: Record<string, { env?: Record<string, string> }> };
    const env = parsed.build?.[channel]?.env ?? {};
    return Object.entries(env).flatMap(([key, value]) => key.startsWith("EXPO_PUBLIC_") && value ? [`${key}=${value}`] : []);
  } catch {
    return [];
  }
}

export async function readWorkflowStatus(userId: string, runId: string, releaseId: string | null) {
  const token = await getExpoUserToken(userId);
  const response = await fetch(`https://api.expo.dev/v2/workflows/runs/${encodeURIComponent(runId)}`, {
    headers: { authorization: `Bearer ${token}` }, cache: "no-store",
  });
  if (!response.ok) {
    const payload = { status: "unknown", runId, error: "Expo accepted the workflow, but its result is not available yet." };
    if (releaseId) await saveRelease(releaseId, "unknown", payload);
    return payload;
  }
  const body = await response.json() as { data?: { status?: string; url?: string; updateGroupId?: string } };
  const state = body.data?.status ?? "";
  const status = /success|finished|completed/i.test(state) ? "published"
    : /fail|error|cancel/i.test(state) ? "failed" : "running";
  const payload = { status, runId, url: body.data?.url ?? null, groupId: body.data?.updateGroupId ?? null };
  if (releaseId && status !== "running") await saveRelease(releaseId, status, payload);
  return payload;
}
