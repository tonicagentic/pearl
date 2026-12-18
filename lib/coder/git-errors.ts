/** Fixed messages only. Git output can echo credentials and is never returned. */
export function classifyGitFailure(action: string, output: string): string {
  const text = output.toLowerCase();
  if (/authentication failed|invalid credentials|http\/2 401|http 401|403|write access to repository not granted|permission denied/.test(text)) {
    return `Git ${action} was denied. Reconnect GitHub and grant this organization, then retry.`;
  }
  if (/repository not found|http\/2 404|http 404/.test(text)) {
    return `Git ${action} could not find the repository. Check the name and that GitHub access includes it.`;
  }
  if (/protected branch|repository rule|ruleset|non-fast-forward|updates were rejected|refusing to allow/.test(text)) {
    return `Git ${action} was rejected by the repository rules. Use a feature branch and repo_sync.`;
  }
  if (/could not resolve host|timed out|operation timed out|connection reset|network is unreachable/.test(text)) {
    return `Git ${action} could not reach GitHub. Retry when the connection is available.`;
  }
  return `Git ${action} failed. Check access, branch history, and repository rules.`;
}

export class GitFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GitFailure";
  }
}
