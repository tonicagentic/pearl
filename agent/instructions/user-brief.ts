import { defineDynamic, defineInstructions } from "eve/instructions";

import { listOpenIssues } from "@/lib/db/issues";
import { listAllGoals } from "@/lib/db/project-goals";
import { listProjects } from "@/lib/db/projects";
import { listWikiPages } from "@/lib/db/wiki";
import { wikiMasterKeyConfigured } from "@/lib/crypto/wiki";
import { issueState } from "@/lib/issues";

import { getProfileForPrincipal } from "#lib/user-profile.js";
import { requirePrincipalUser } from "../lib/principal.ts";
import { syncTurnClientIntent } from "../lib/turn-context.ts";

const GOAL_CAP = 5;
const ISSUE_CAP = 5;

/**
 * Compact cross-kind “You” brief: profile pointer, active goals, open issues,
 * wiki count, project count. Bodies stay behind tools. When an Active project
 * is already on the turn, keep this thinner (skip project count noise).
 */
export default defineDynamic(async (ctx) => {
  const messages = await ctx.messages();
  const intent = syncTurnClientIntent(messages);
  const hasActiveProject = Boolean(intent.projectId);

  const auth = await requirePrincipalUser(ctx.session.auth.current);
  if ("error" in auth) return null;
  const { userId } = auth;

  const [profileResult, goals, openIssues, projects, wikiPages] =
    await Promise.all([
      getProfileForPrincipal(ctx.session.auth.current).catch(() => ({
        found: false as const,
        profile: {} as Record<string, never>,
      })),
      listAllGoals(userId).catch(() => []),
      listOpenIssues(userId).catch(() => []),
      listProjects(userId).catch(() => []),
      wikiMasterKeyConfigured()
        ? listWikiPages(userId).catch(() => [])
        : Promise.resolve([]),
    ]);

  const activeGoals = goals.filter((g) => g.status === "active");
  const activeIssues = openIssues.filter((row) => issueState(row) === "active");
  const activeProjects = projects.filter(
    (p) =>
      p.status === "in_progress" ||
      p.status === "ongoing" ||
      p.status === "planned",
  );

  const lines: string[] = [
    "You (user brief — use tools for full detail; never invent missing rows):",
  ];

  if (profileResult.found) {
    const p = profileResult.profile as Record<string, unknown>;
    const name =
      typeof p.displayName === "string" && p.displayName.trim()
        ? p.displayName.trim()
        : null;
    const home =
      typeof p.primaryResidence === "string" && p.primaryResidence.trim()
        ? p.primaryResidence.trim()
        : null;
    const plan =
      typeof p.planPreferences === "string" && p.planPreferences.trim()
        ? p.planPreferences.trim().slice(0, 120)
        : null;
    const bits = [name, home, plan].filter(Boolean);
    lines.push(
      bits.length > 0
        ? `- Profile: ${bits.join(" · ")} (get_profile for more)`
        : "- Profile: on file (get_profile when identity/fit/home matters)",
    );
  } else {
    lines.push(
      "- Profile: none yet (Settings → Identity/Plan; get_profile returns found:false)",
    );
  }

  if (activeGoals.length === 0) {
    lines.push("- Active goals: none (list_goals)");
  } else {
    const shown = activeGoals.slice(0, GOAL_CAP);
    for (const g of shown) {
      const date = g.targetDate ? ` · target ${g.targetDate}` : "";
      const proj = g.projectName ? ` · ${g.projectName}` : "";
      lines.push(`- Goal: ${g.title}${date}${proj}`);
    }
    if (activeGoals.length > GOAL_CAP) {
      lines.push(
        `  …and ${activeGoals.length - GOAL_CAP} more active (list_goals)`,
      );
    }
  }

  if (activeIssues.length === 0) {
    lines.push("- Open issues needing attention: none (list_issues)");
  } else {
    const shown = activeIssues.slice(0, ISSUE_CAP);
    for (const issue of shown) {
      const area = issue.areaName ? ` · ${issue.areaName}` : "";
      lines.push(`- Issue: ${issue.title}${area}`);
    }
    if (activeIssues.length > ISSUE_CAP) {
      lines.push(
        `  …and ${activeIssues.length - ISSUE_CAP} more (list_issues)`,
      );
    }
  }

  if (wikiMasterKeyConfigured()) {
    lines.push(
      wikiPages.length === 0
        ? "- Wiki: empty (propose saves for procedures; outline injects when pages exist)"
        : `- Wiki: ${wikiPages.length} page${wikiPages.length === 1 ? "" : "s"} (outline may be injected separately; search_wiki / read_wiki_page for bodies)`,
    );
  }

  if (!hasActiveProject) {
    const n = activeProjects.length;
    const total = projects.length;
    lines.push(
      total === 0
        ? "- Projects: none yet (list_projects; create only when they ask by name)"
        : `- Projects: ${n} active-ish of ${total} total (list_projects; attach or @mention for Active project brief)`,
    );
  } else {
    lines.push(
      "- Active project brief is injected separately for this turn; use project tools against that id.",
    );
  }

  return defineInstructions({
    role: "system",
    content: lines.join("\n"),
  });
});
