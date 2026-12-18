import { defineWorkflowTool } from "eve/tools";
import { sleep } from "eve/workflow";
import { z } from "zod";

type WatchInput = {
  readonly repo: string;
  readonly sha: string;
  readonly auth: { readonly principalType?: string; readonly issuer?: string; readonly principalId?: string } | null;
};

async function readChecks(input: WatchInput) {
  "use step";
  const { requireCoderUserId } = await import("@/lib/coder/principal");
  const { readCommitChecks } = await import("@/lib/coder/commit-checks");
  const auth = requireCoderUserId(input.auth);
  if ("error" in auth) return { blocked: true, state: "unknown" as const, sha: input.sha, error: auth.error };
  return readCommitChecks(auth.userId, input.repo, input.sha);
}

export default defineWorkflowTool({
  description: "Watch GitHub checks for one commit and return when they finish. Does not merge or publish.",
  inputSchema: z.object({
    repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
    sha: z.string().regex(/^[a-f0-9]{40}$/),
  }),
  async task(input, ctx) {
    "use workflow";
    let unknown = 0;
    for (let attempt = 0; attempt < 45; attempt += 1) {
      const summary = await readChecks({ ...input, auth: ctx.session.auth.current ?? null });
      if ("blocked" in summary) return summary;
      if (summary.state === "green" || summary.state === "failure") return summary;
      if (summary.state === "unknown") {
        unknown += 1;
        if (unknown >= 3) return summary;
      }
      await sleep("60s");
    }
    return { state: "unknown", sha: input.sha, error: "Checks did not finish. Look at GitHub before merging." };
  },
});