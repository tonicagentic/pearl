export type GitFailureCode =
  | "auth"
  | "not_found"
  | "rules"
  | "network"
  | "sandbox_template_missing"
  | "sandbox_runtime"
  | "unknown";

export type GitFailureDetail = {
  readonly code: GitFailureCode;
  readonly message: string;
};

/** Fixed messages only. Git output can echo credentials and is never returned. */
export function classifyGitFailure(action: string, output: string): GitFailureDetail {
  const text = output.toLowerCase();
  if (
    /sandbox template|template .* not available to this runtime|sandboxtemplatenotprovisionederror/.test(
      text,
    )
  ) {
    return {
      code: "sandbox_template_missing",
      message:
        "Code runtime template is unavailable on this deployment. Rebuild and redeploy before retrying repository checkout.",
    };
  }
  if (
    /sandbox|@vercel\/sandbox|session\.runcommand|failed to start|spawn|vm/.test(
      text,
    )
  ) {
    return {
      code: "sandbox_runtime",
      message:
        "Code runtime failed before Git could run. Retry once, then redeploy if this persists.",
    };
  }
  if (/authentication failed|invalid credentials|http\/2 401|http 401|403|write access to repository not granted|permission denied/.test(text)) {
    return {
      code: "auth",
      message: `Git ${action} was denied. Reconnect GitHub and grant this organization, then retry.`,
    };
  }
  if (/repository not found|http\/2 404|http 404/.test(text)) {
    return {
      code: "not_found",
      message: `Git ${action} could not find the repository. Check the name and that GitHub access includes it.`,
    };
  }
  if (/protected branch|repository rule|ruleset|non-fast-forward|updates were rejected|refusing to allow/.test(text)) {
    return {
      code: "rules",
      message: `Git ${action} was rejected by the repository rules. Use a feature branch and repo_sync.`,
    };
  }
  if (/could not resolve host|timed out|operation timed out|connection reset|network is unreachable/.test(text)) {
    return {
      code: "network",
      message: `Git ${action} could not reach GitHub. Retry when the connection is available.`,
    };
  }
  return {
    code: "unknown",
    message: `Git ${action} failed. Check access, branch history, and repository rules.`,
  };
}

export class GitFailure extends Error {
  readonly code: GitFailureCode;

  constructor(detail: string | GitFailureDetail) {
    const resolved =
      typeof detail === "string"
        ? ({ code: "unknown", message: detail } as const)
        : detail;
    super(resolved.message);
    this.name = "GitFailure";
    this.code = resolved.code;
  }
}
