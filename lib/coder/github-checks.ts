export type CheckSummary = {
  readonly state: "green" | "pending" | "failure" | "unknown";
  readonly draft: boolean;
  readonly mergeable: string | null;
  readonly sha: string;
  readonly checks: readonly {
    readonly name: string;
    readonly status: string;
    readonly conclusion: string | null;
  }[];
  readonly failures: readonly { readonly name: string; readonly summary: string }[];
};

type CheckRun = {
  readonly name?: string;
  readonly status?: string;
  readonly conclusion?: string | null;
  readonly output?: { readonly title?: string | null; readonly summary?: string | null };
};

const SUCCESS = new Set(["success", "skipped", "neutral"]);

function clean(value: string): string {
  return value.replace(/\b(?:bearer|token|secret|password)\b[^\s]*/gi, "[redacted]").slice(0, 700);
}

/** Decide whether a commit is ready to merge. Empty evidence is unknown, not green. */
export function summarizeChecks(input: {
  readonly sha: string;
  readonly draft?: boolean;
  readonly mergeable?: string | null;
  readonly status?: string | null;
  readonly runs?: readonly CheckRun[];
}): CheckSummary {
  const runs = input.runs ?? [];
  const checks = runs.map((run) => ({
    name: run.name?.trim() || "check",
    status: run.status ?? "unknown",
    conclusion: run.conclusion ?? null,
  }));
  const failures = runs.flatMap((run) => {
    if (run.conclusion !== "failure" && run.conclusion !== "cancelled" && run.conclusion !== "timed_out" && run.conclusion !== "action_required") {
      return [];
    }
    const summary = [run.output?.title, run.output?.summary].filter(Boolean).join("\n");
    return [{ name: run.name?.trim() || "check", summary: clean(summary || "The check failed without a summary.") }];
  });
  let state: CheckSummary["state"] = "unknown";
  const pending = checks.some((check) => check.status !== "completed") || input.status === "pending";
  const failed = failures.length > 0 || input.status === "failure" || input.status === "error";
  const evidence = checks.length > 0 || Boolean(input.status);
  if (failed) state = "failure";
  else if (pending) state = "pending";
  else if (evidence && (checks.length === 0 || checks.every((check) => check.conclusion && SUCCESS.has(check.conclusion))) &&
      (!input.status || input.status === "success")) state = "green";
  return {
    state,
    draft: input.draft === true,
    mergeable: input.mergeable ?? null,
    sha: input.sha,
    checks,
    failures,
  };
}

export function mergeBlocker(summary: CheckSummary, approvedSha: string): string | null {
  if (summary.sha !== approvedSha) return "The pull request head changed. Review the new commit before merging.";
  if (summary.draft) return "The pull request is still a draft.";
  if (summary.mergeable === "dirty") {
    return "The pull request conflicts with its base. Use repo_sync, resolve the listed files, test, and push the feature branch.";
  }
  if (summary.mergeable !== "clean") return `GitHub has not confirmed that the pull request can merge (${summary.mergeable ?? "unknown"}).`;
  if (summary.state === "pending") return "Checks are still running.";
  if (summary.state === "failure") {
    const detail = summary.failures.map((failure) => `${failure.name}: ${failure.summary}`).join("\n");
    return `Checks failed.\n${detail}`.slice(0, 2000);
  }
  if (summary.state !== "green") return "No completed checks confirm this commit. Wait for CI or inspect the repository rules.";
  return null;
}
