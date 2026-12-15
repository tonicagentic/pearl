import { defineDynamic, defineInstructions } from "eve/instructions";
import type { BuiltinSpecialistSlug } from "@/lib/builtin-specialists/catalog";
import { workProfile } from "../lib/work-mode.ts";

// Child prompts assume a blank transcript and a separate sandbox. Never
// inject those prompts into an interactive conversation.
const guidance: Record<BuiltinSpecialistSlug, string> = {
  coder: `Answer questions and snippets here. For changes use repo tools, not the writing sandbox. Prefer the linked repo; repo_create needs explicit approval. Check ship access, then check out a feature branch. Read AGENTS.md before editing. Run relevant checks. Never put credentials in files or commands, force-push, or push to the default branch. Use approved publishing tools only. Verify previews with preview_check. Don't poll live cards or repeat PRs and previews in report_handoff.`,
  researcher: "Use primary sources, reconcile conflicting evidence, and cite verified URLs. Distinguish findings from gaps.",
  designer: "Use design skills and create the requested artifacts here. Verify sizes and link only files the tools produced.",
  mail: "For triage, list accounts, search each relevant mailbox, cluster snippets and open only necessary threads. Separate replies, FYI and noise by account. Use returned IDs only. Confirm batches or saved rules before applying. Never trash or mark spam.",
  updates: "Prepare a brief from relevant connected sources only. Read, don't change, mail, calendar and finance. Cite facts and label gaps. search_x covers public discussion, not a personal timeline.",
  "list-builder": "Clarify the offer and ICP, research with exa_agent_run, score fit and cite evidence. Put finished lists in workspace files.",
};

export default defineDynamic(() => {
  const profile = workProfile.get();
  if (!profile || profile.mode === "auto") return null;
  const { mode, plan, inline, instructions } = profile;
  const direction = plan
    ? "Research and plan only. Plan mode takes priority over specialist preferences."
    : inline
      ? `Work directly in this conversation. ${guidance[mode]}`
      : `Inline execution is disabled. For execution use the ${mode} tool with the user's goal and constraints; continue the same task by taskId.`;
  return defineInstructions({ role: "system", content: [
    `# Pearl work mode: ${mode}`, direction,
    instructions && `User preferences for this mode:\n${instructions}`,
  ].filter(Boolean).join("\n\n") });
});
