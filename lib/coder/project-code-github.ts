import { branchName, repoSlug } from "./workspace-git.ts";
import { ProjectCodeError, type CodeSessionRoot } from "./project-code-model.ts";

async function githubToken(userId: string): Promise<string> {
  const { getGithubUserToken } = await import("@/lib/connections/tokens");
  try {
    return await getGithubUserToken(userId);
  } catch {
    throw new ProjectCodeError("Connect GitHub to access the selected Code repositories.", 403);
  }
}

async function githubResponse(repo: string, token: string, path: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15_000);
  try {
    return await fetch(`https://api.github.com/repos/${repoSlug.parse(repo)}${path}`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
      redirect: "error", cache: "no-store",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch {
    signal?.throwIfAborted();
    throw new ProjectCodeError("Could not verify repository access with GitHub. Try again.", 503);
  }
}

async function repository(repo: string, token: string, signal?: AbortSignal) {
  const response = await githubResponse(repo, token, "", signal);
  if ([401, 403, 404, 451].includes(response.status) && response.headers.get("x-ratelimit-remaining") !== "0") {
    throw new ProjectCodeError(`GitHub access to ${repo} is unavailable.`, 403);
  }
  if (!response.ok) throw new ProjectCodeError("Could not verify repository access with GitHub. Try again.", 503);
  const result = await response.json() as { default_branch?: string; full_name?: string };
  if (result.full_name?.toLowerCase() !== repo.toLowerCase()) {
    throw new ProjectCodeError(`The GitHub repository ${repo} is no longer available at that name.`, 403);
  }
  return result;
}

export async function resolveGitHubBranch(userId: string, repo: string, ref?: string, signal?: AbortSignal) {
  const token = await githubToken(userId);
  const meta = await repository(repo, token, signal);
  const branch = branchName.safeParse(ref ?? meta.default_branch);
  if (!branch.success) throw new ProjectCodeError(`Select a valid branch for ${repo}.`, 400);
  const path = `/git/ref/heads/${branch.data.split("/").map(encodeURIComponent).join("/")}`;
  const response = await githubResponse(repo, token, path, signal);
  if (response.status === 404 || response.status === 409) {
    throw new ProjectCodeError(`Branch ${branch.data} is not available in ${repo}.`, 400);
  }
  if (!response.ok) throw new ProjectCodeError("Could not verify the branch with GitHub. Try again.", 503);
  const result = await response.json() as { ref?: string; object?: { type?: string } };
  if (result.ref !== `refs/heads/${branch.data}` || result.object?.type !== "commit") {
    throw new ProjectCodeError(`Branch ${branch.data} is not available in ${repo}.`, 400);
  }
  return branch.data;
}

export async function assertGitHubRootAccess(userId: string, roots: CodeSessionRoot[], signal?: AbortSignal) {
  const repos = roots.flatMap(root => root.kind === "repo" ? [root.repo] : []);
  if (!repos.length) return;
  const token = await githubToken(userId);
  // Wait for every result so a revoked repo wins over an unrelated transient
  // failure. Do not leave an already-running VM open on a definite denial.
  const checked = await Promise.allSettled(repos.map(repo => repository(repo, token, signal)));
  const errors = checked.flatMap(result => result.status === "rejected" ? [result.reason] : []);
  if (errors.length) throw errors.find(error => error instanceof ProjectCodeError && error.status === 403) ?? errors[0];
}
