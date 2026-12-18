import { getGithubUserToken } from "@/lib/connections/tokens";
import { summarizeChecks, type CheckSummary } from "./github-checks.ts";

/** Read one commit's GitHub checks. A missing commit is unknown, not green. */
export async function readCommitChecks(userId: string, repo: string, sha: string): Promise<CheckSummary> {
  const token = await getGithubUserToken(userId);
  const headers = {
    authorization: `Bearer ${token}`, accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
  const [statusResponse, runsResponse] = await Promise.all([
    fetch(`https://api.github.com/repos/${repo}/commits/${sha}/status`, { headers, cache: "no-store" }),
    fetch(`https://api.github.com/repos/${repo}/commits/${sha}/check-runs?per_page=100`, { headers, cache: "no-store" }),
  ]);
  if (!statusResponse.ok || !runsResponse.ok) {
    return summarizeChecks({ sha, status: null, runs: [] });
  }
  const status = await statusResponse.json() as { state?: string };
  const runs = await runsResponse.json() as { check_runs?: Parameters<typeof summarizeChecks>[0]["runs"] };
  return summarizeChecks({ sha, status: status.state, runs: runs.check_runs });
}
