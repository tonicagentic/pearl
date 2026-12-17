import { defineDynamic, defineInstructions } from "eve/instructions";

import { requireCoderUserId } from "@/lib/coder/principal";
import { getCoderSettings } from "@/lib/coder/settings-store";
import { workProfile } from "../lib/work-mode.ts";

/**
 * Inject the user's saved Coder preferences (default repo, PR mode, push
 * approval policy) into inline Code turns.
 */
export default defineDynamic(async (ctx) => {
  const profile = workProfile.get();
  if (!profile || profile.mode !== "coder" || !profile.inline || profile.plan) return null;
  const auth = requireCoderUserId(ctx.session.auth.current);
  if ("error" in auth) return null;

  const settings = await ctx.memo(
    ["coder-settings-instructions", ctx.session.id, auth.userId],
    () => getCoderSettings(auth.userId),
  );

  const lines: string[] = [];
  if (settings.defaultRepo) {
    lines.push(
      `- Default repository: \`${settings.defaultRepo}\`. Use this repo when the request does not specify another \`owner/repo\` and does not ask to create a new repository.`,
    );
  }
  if (settings.prMode === "ready") {
    lines.push(
      "- Pull request mode: open pull requests ready for review, unless the user asks for a draft. repo_draft_pr opens a draft; mark it ready when GitHub allows.",
    );
  } else {
    lines.push(
      "- Pull request mode: open pull requests with repo_draft_pr, unless the user asks for ready-for-review.",
    );
  }
  if (settings.pushApproval === "auto") {
    lines.push(
      "- Push approvals: feature-branch pushes are pre-approved (still never push directly to `main`/`master`, and still require approval to merge or deploy to production).",
    );
  }

  if (lines.length === 0) return null;

  return defineInstructions({
    role: "system",
    content: ["## User Coder preferences", "", ...lines].join("\n"),
  });
});
