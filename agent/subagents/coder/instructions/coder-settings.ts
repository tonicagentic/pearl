import { defineDynamic, defineInstructions } from "eve/instructions";

import { requireCoderUserId } from "@/lib/coder/principal";
import { getCoderSettings } from "@/lib/coder/settings-store";

/**
 * Inject the user's saved Coder preferences (default repo, PR mode, push
 * approval policy) into Coder subagent turns.
 */
export default defineDynamic(async (ctx) => {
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
      "- Pull request mode: open pull requests as **ready for review** (omit `--draft` on `gh pr create`), unless the user asks for a draft.",
    );
  } else {
    lines.push(
      "- Pull request mode: open pull requests as **draft** (`--draft`), unless the user asks for ready-for-review.",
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
