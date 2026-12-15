import { defineDynamic, defineInstructions } from "eve/instructions";
import { and, asc, eq, inArray } from "drizzle-orm";

import { planMirrorPath } from "@/agent/lib/plan-mirror";
import { db } from "@/lib/db/client";
import {
  project,
  projectArtifact,
  projectGoal,
  projectLink,
  projectPin,
  workbenchPin,
  type Project,
} from "@/lib/db/schema";
import {
  extractProjectMentions,
  resolveTurnProjectId,
} from "@/lib/chat/project-mentions";

import { latestUserTextFromMessages } from "../lib/lane-tools.ts";
import { principalUserId } from "../lib/principal.ts";
import { indexLines } from "./lib/brief.ts";
import {
  syncTurnClientIntent,
  turnClientIntent,
} from "../lib/turn-context.ts";

// When the turn is attached to a verified project — from clientContext or a
// single @-mention — inject its name, properties, instructions, active goals,
// file index, URL links, and linked repos. Extra @-mentioned projects get a
// "Referenced projects" brief; tools must pass projectId to use those.
// Bodies stay out of the prompt — use read_project_file / list_goals when a
// specific document or full goal notes are needed.

type BriefProject = Pick<
  Project,
  "id" | "name" | "instructions" | "status" | "priority" | "startDate" | "targetDate"
>;

type ProjectBriefBundle = {
  readonly owned: BriefProject;
  readonly fileLines: readonly string[];
  readonly linkLines: readonly string[];
  readonly repoLines: readonly string[];
  readonly goalLines: readonly string[];
};

const CAP = 6;

async function loadProjectBrief(
  userId: string,
  owned: BriefProject,
): Promise<ProjectBriefBundle> {
  // Already verified against project.userId. Keep the owner predicate on
  // each index too, without re-fetching the same project four more times.
  const [files, pins, links, goals] = await Promise.all([
    db.select({
      id: projectArtifact.id,
      pathname: projectArtifact.pathname,
      title: projectArtifact.title,
    })
      .from(projectArtifact)
      .where(and(eq(projectArtifact.projectId, owned.id), eq(projectArtifact.userId, userId)))
      .orderBy(asc(projectArtifact.sortOrder), asc(projectArtifact.createdAt))
      .limit(CAP + 1),
    db.select({
      id: workbenchPin.id,
      owner: workbenchPin.owner,
      name: workbenchPin.name,
      vercelProjectId: workbenchPin.vercelProjectId,
      expoProjectId: workbenchPin.expoProjectId,
    })
      .from(projectPin)
      .innerJoin(workbenchPin, eq(projectPin.pinId, workbenchPin.id))
      .where(and(eq(projectPin.projectId, owned.id), eq(workbenchPin.userId, userId)))
      .orderBy(asc(projectPin.sortOrder), asc(workbenchPin.owner), asc(workbenchPin.name))
      .limit(CAP + 1),
    db.select({ id: projectLink.id, title: projectLink.title, url: projectLink.url })
      .from(projectLink)
      .where(and(eq(projectLink.projectId, owned.id), eq(projectLink.userId, userId)))
      .orderBy(asc(projectLink.sortOrder), asc(projectLink.createdAt))
      .limit(CAP + 1),
    db.select({
      id: projectGoal.id,
      title: projectGoal.title,
      targetDate: projectGoal.targetDate,
    })
      .from(projectGoal)
      .where(
        and(
          eq(projectGoal.projectId, owned.id),
          eq(projectGoal.userId, userId),
          eq(projectGoal.status, "active"),
        ),
      )
      .orderBy(asc(projectGoal.targetDate), asc(projectGoal.updatedAt))
      .limit(CAP + 1),
  ]);

  const fileLines =
    files.length === 0
      ? ["(no project files yet)"]
      : files.map((row) => {
          const base = row.pathname.split("/").pop() ?? row.title;
          const slug = base.replace(/\.md$/i, "");
          const path = row.pathname.includes(`docs/plans/${owned.id}/`)
            ? planMirrorPath(owned.id, slug)
            : `(library) ${row.pathname}`;
          return `- ${row.title} (id: ${row.id}, path: ${path})`;
        });

  const linkLines =
    links.length === 0
      ? ["(no URL links yet)"]
      : links.map(
          (link) => `- ${link.title} (id: ${link.id}, url: ${link.url})`,
        );

  const repoLines =
    pins.length === 0
      ? ["(no repos linked yet)"]
      : pins.map((pin) => {
          const vercel = pin.vercelProjectId
            ? `, vercelProjectId: ${pin.vercelProjectId}`
            : "";
          const expo = pin.expoProjectId
            ? `, expoProjectId: ${pin.expoProjectId}`
            : "";
          return `- ${pin.owner}/${pin.name} (pin id: ${pin.id}${vercel}${expo})`;
        });

  const goalLines =
    goals.length === 0
      ? ["(no active goals)"]
      : goals.map((goal) => {
          const date = goal.targetDate ? `, target: ${goal.targetDate}` : "";
          return `- ${goal.title} (id: ${goal.id}${date})`;
        });

  return {
    owned,
    fileLines: indexLines(fileLines, CAP, "More files: list_project_files."),
    linkLines: indexLines(
      linkLines, CAP, "Additional links omitted; ask before assuming a URL.", 3_000,
    ),
    repoLines: indexLines(
      repoLines, CAP, "More linked repos; clarify the target if needed.",
    ),
    goalLines: indexLines(goalLines, CAP, "More active goals: list_goals."),
  };
}

function formatActiveBrief(bundle: ProjectBriefBundle): string {
  const { owned, fileLines, linkLines, repoLines, goalLines } = bundle;
  const instructions = owned.instructions.trim();
  return [
    "# Active project",
    "",
    `Name: ${owned.name}`,
    `Project id: ${owned.id}`,
    `Status: ${owned.status}`,
    `Priority: ${owned.priority}`,
    `Start date: ${owned.startDate ?? "(none)"}`,
    `Target date: ${owned.targetDate ?? "(none)"}`,
    "",
    instructions
      ? ["## Project instructions", "", instructions].join("\n")
      : "## Project instructions\n\n(none set)",
    "",
    "## Active goals",
    "",
    ...goalLines,
    "",
    "Call list_goals when you need notes or done goals. Do not invent goals",
    "that are not listed.",
    "",
    "## Files in this project",
    "",
    ...fileLines,
    "",
    "Call read_project_file (or read_file on the path) when you need a file",
    "body. Project files under /workspace/docs/plans/ are the source of",
    "truth. Do not invent files that are not listed.",
    "",
    "## URL links in this project",
    "",
    ...linkLines,
    "",
    "## Repos in this project",
    "",
    ...repoLines,
    "",
    "When building software for this project, prefer these linked repos",
    "unless the user names a different repo. Do not invent repos",
    "that are not listed.",
  ].join("\n");
}

function formatReferencedBrief(bundle: ProjectBriefBundle): string {
  const { owned, fileLines, linkLines, repoLines, goalLines } = bundle;
  const instructions = owned.instructions.trim();
  return [
    `### ${owned.name} (id: ${owned.id})`,
    "",
    `Status: ${owned.status}`,
    `Priority: ${owned.priority}`,
    `Start date: ${owned.startDate ?? "(none)"}`,
    `Target date: ${owned.targetDate ?? "(none)"}`,
    "",
    instructions
      ? ["#### Project instructions", "", instructions].join("\n")
      : "#### Project instructions\n\n(none set)",
    "",
    "#### Active goals",
    "",
    ...goalLines,
    "",
    "#### Files",
    "",
    ...fileLines,
    "",
    "#### URL links",
    "",
    ...linkLines,
    "",
    "#### Repos",
    "",
    ...repoLines,
  ].join("\n");
}

async function projectBrief(
  userId: string,
  chatProjectId: string | null,
  mentions: string[],
) {
  const ids = chatProjectId ? [chatProjectId, ...mentions] : mentions;
  const rows = await db
    .select({
      id: project.id,
      name: project.name,
      instructions: project.instructions,
      status: project.status,
      priority: project.priority,
      startDate: project.startDate,
      targetDate: project.targetDate,
    })
    .from(project)
    .where(and(eq(project.userId, userId), inArray(project.id, ids)))
    .limit(ids.length);
  const verified = mentions.flatMap((id) => rows.filter((row) => row.id === id));
  const activeId = resolveTurnProjectId({
    chatProjectId,
    verifiedMentionIds: verified.map((row) => row.id),
  });
  const activeOwned = rows.find((row) => row.id === activeId);
  const referenced = verified.filter((row) => row.id !== activeId);

  if (!activeOwned && referenced.length === 0) return null;

  const sections: string[] = [];
  sections.push(
    "Project indexes at turn start; prefer newer tool results. Mentions look like `:project[Name]{name=<id>}`.",
  );
  sections.push("");

  if (activeOwned) {
    const brief = await loadProjectBrief(userId, activeOwned);
    sections.push(formatActiveBrief(brief));
  }

  if (referenced.length > 0) {
    if (sections.length > 2) sections.push("");
    sections.push("# Referenced projects");
    sections.push("");
    sections.push(
      activeOwned
        ? "These projects were @-mentioned in the latest user message. They are"
        : "Several projects were @-mentioned and none is the chat default.",
      activeOwned
        ? "not the default workspace. Pass projectId to project tools to use them."
        : "Pass projectId to project tools; do not guess which one is active.",
      "",
    );
    const briefs = await Promise.all(referenced.map((row) => loadProjectBrief(userId, row)));
    for (const brief of briefs) {
      sections.push(formatReferencedBrief(brief));
      sections.push("");
    }
  }

  return { activeId: activeOwned?.id ?? null, content: sections.join("\n").trim() };
}

export default defineDynamic(async (ctx) => {
  const messages = await ctx.messages();
  const intent = syncTurnClientIntent(messages);
  const userId = principalUserId(ctx.session.auth.current);
  if (!userId) return null;
  const mentions = extractProjectMentions(
    latestUserTextFromMessages(messages), 5,
  ).map((row) => row.id);
  if (!intent.projectId && !mentions.length) return null;

  // Cache only JSON, not the timestamp-bearing ORM rows. Steering can
  // change the target within a turn, even when message count stays fixed.
  const brief = await ctx.memo(
    ["project-brief", userId, ctx.turn?.id ?? null, intent.projectId, mentions],
    () => projectBrief(userId, intent.projectId, mentions),
  );
  if (!brief) return null;
  if (brief.activeId !== intent.projectId) {
    turnClientIntent.update((current) => ({ ...current, projectId: brief.activeId }));
  }
  return defineInstructions({ content: brief.content, role: "system" });
});
