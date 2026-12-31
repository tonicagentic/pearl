import { defineDynamic, defineInstructions } from "eve/instructions";

import { requireCoderUserId } from "@/lib/coder/principal";
import { getCoderSettings } from "@/lib/coder/settings-store";
import { currentToolNames } from "../lib/lane-tools.ts";
import { specialistToolsEnabled, workProfile } from "../lib/work-mode.ts";
import { usesCodeTools } from "./lib/specialist-guidance.ts";

/**
 * Inject the user's saved Coder preferences (default repo, PR mode, push
 * approval policy) into inline Code turns.
 */
export default defineDynamic(async (ctx) => {
  const profile = workProfile.get();
  if (!profile || !specialistToolsEnabled()) return null;
  if (profile.sandbox === "bash") {
    return defineInstructions({
      role: "system",
      content: "This chat uses Cloud Bash (just-bash). No native processes or repository checkout. If a task requires those, offer to start a separate Cloud Code session; never claim files transfer automatically.",
    });
  }
  if (profile.mode !== "coder" && !usesCodeTools(currentToolNames(await ctx.messages()))) return null;
  const auth = requireCoderUserId(ctx.session.auth.current);
  if ("error" in auth) return null;

  const { settings, projectCode } = await ctx.memo(
    ["coder-settings-instructions", ctx.session.id, auth.userId],
    async () => {
      const { isDatabaseConfigured } = await import("@/lib/db/client");
      const [settings, projectCode] = await Promise.all([
        getCoderSettings(auth.userId),
        isDatabaseConfigured() ? import("@/lib/db/project-code").then(({ getProjectCodeChatByWriter }) =>
          getProjectCodeChatByWriter(ctx.session.id, auth.userId)) : null,
      ]);
      return { settings, projectCode: Boolean(projectCode) };
    },
  );

  const lines: string[] = [];
  if (projectCode) {
    lines.push(
      "- This chat has a Cloud Code workspace. Call `code_workspace_roots` to discover its selected branches and folders. Use only those roots for workspace changes, even when the project brief lists other repository pins. Use `code_workspace_shell` to work in a folder or run a command across selected roots.",
    );
  } else if (settings.defaultRepo) {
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
