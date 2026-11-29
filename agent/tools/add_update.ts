import { defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import { getGoal } from "@/lib/db/project-goals";
import { getProject, getProjectByName } from "@/lib/db/projects";
import {
  bumpProjectUpdatedAt,
  createGoalUpdate,
  createProjectUpdate,
} from "@/lib/db/project-updates";
import { requirePrincipalUser } from "#lib/principal.js";
import {
  isPlanMode,
  planModeBlocked,
  turnClientIntent,
} from "#lib/turn-context.js";

function formatAddUpdatePrompt(input: {
  readonly body: string;
  readonly goalId?: string;
  readonly projectName?: string;
  readonly projectId?: string;
}): string {
  const lines = ["Post this update?", input.body.trim()];
  if (input.goalId?.trim()) {
    lines.push(`Goal id: ${input.goalId.trim()}`);
  } else if (input.projectName?.trim()) {
    lines.push(`Project: ${input.projectName.trim()}`);
  } else if (input.projectId?.trim()) {
    lines.push(`Project id: ${input.projectId.trim()}`);
  }
  return lines.join("\n");
}

/**
 * Append a short progress post to a goal or project activity feed.
 *
 * Distinct from update_goal (which rewrites the goal row / definition of
 * done). Gated with once(); blocked in plan mode.
 */
const tool = defineTool({
  approval: {
    request: once(),
    prompt: ({ input }) => formatAddUpdatePrompt(input),
  },
  description:
    "Post a short progress update on a goal or project activity feed. " +
    "Use for “what happened” / status notes — not for rewriting a goal’s " +
    "definition of done (use update_goal for that) and not for long notes. " +
    "Pass goalId to file on a goal (also appears on that goal’s project). " +
    "Otherwise pass projectName or projectId; when the chat is attached to a " +
    "project and none is passed, file on that project.",
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("add_update");
    }

    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to post an update for." };
    }
    const { userId } = auth;

    const body = input.body.trim();
    if (!body) {
      return { error: "The update needs some text." };
    }

    try {
      if (input.goalId?.trim()) {
        const goal = await getGoal(userId, input.goalId.trim());
        if (!goal) {
          return { error: "Unknown goal id." };
        }
        const update = await createGoalUpdate(userId, goal.id, body);
        if (!update) {
          return { error: "Could not create the update." };
        }
        await bumpProjectUpdatedAt(userId, update.projectId);
        return {
          id: update.id,
          body: update.body,
          goalId: update.goalId,
          goalTitle: update.goalTitle,
          projectId: update.projectId,
          projectName: update.projectName,
          createdAt: update.createdAt,
        };
      }

      let projectId: string | null = null;
      if (input.projectId?.trim()) {
        const known = await getProject(userId, input.projectId.trim());
        if (!known) {
          return { error: "Unknown project id." };
        }
        projectId = known.id;
      } else if (input.projectName?.trim()) {
        const known = await getProjectByName(userId, input.projectName.trim());
        if (!known) {
          return {
            error:
              "Unknown project name. Pass goalId, projectName, or projectId.",
          };
        }
        projectId = known.id;
      } else {
        const attached = turnClientIntent.get().projectId;
        if (attached) {
          const known = await getProject(userId, attached);
          if (known) projectId = known.id;
        }
      }

      if (!projectId) {
        return {
          error:
            "Pass a goalId, projectName, or projectId (or chat from a project).",
        };
      }

      const update = await createProjectUpdate(userId, projectId, body);
      if (!update) {
        return { error: "Could not create the update." };
      }
      await bumpProjectUpdatedAt(userId, update.projectId);
      return {
        id: update.id,
        body: update.body,
        goalId: update.goalId,
        goalTitle: update.goalTitle,
        projectId: update.projectId,
        projectName: update.projectName,
        createdAt: update.createdAt,
      };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Could not create the update.",
      };
    }
  },
  inputSchema: z.object({
    body: z.string().max(4_000),
    goalId: z.string().optional(),
    projectName: z.string().max(120).optional(),
    projectId: z.string().optional(),
  }),
  outputSchema: z.object({
    error: z.string().optional(),
    id: z.string().optional(),
    body: z.string().optional(),
    goalId: z.string().nullable().optional(),
    goalTitle: z.string().nullable().optional(),
    projectId: z.string().nullable().optional(),
    projectName: z.string().nullable().optional(),
    createdAt: z.string().optional(),
  }),
});

export default tool;
