import { defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import {
  getProject,
  getProjectByName,
  updateProject,
} from "@/lib/db/projects";
import type { ProjectPriority, ProjectStatus } from "@/lib/db/schema";

import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

const PROJECT_STATUSES = [
  "backlog",
  "planned",
  "in_progress",
  "ongoing",
  "completed",
  "canceled",
] as const satisfies readonly ProjectStatus[];

const PROJECT_PRIORITIES = [
  "none",
  "urgent",
  "high",
  "medium",
  "low",
] as const satisfies readonly ProjectPriority[];

function formatUpdateProjectPrompt(input: {
  readonly projectId?: string;
  readonly projectName?: string;
  readonly name?: string;
  readonly instructions?: string;
  readonly status?: ProjectStatus;
  readonly priority?: ProjectPriority;
  readonly startDate?: string | null;
  readonly targetDate?: string | null;
}): string {
  const lines = ["Update this project?"];
  if (input.name?.trim()) lines.push(`Name: ${input.name.trim()}`);
  else if (input.projectName?.trim()) {
    lines.push(`Project: ${input.projectName.trim()}`);
  } else if (input.projectId?.trim()) {
    lines.push(`id: ${input.projectId.trim()}`);
  }
  if (input.status) lines.push(`Status: ${input.status}`);
  if (input.priority) lines.push(`Priority: ${input.priority}`);
  if (input.startDate != null && String(input.startDate).trim()) {
    lines.push(`Start: ${String(input.startDate).trim()}`);
  }
  if (input.targetDate != null && String(input.targetDate).trim()) {
    lines.push(`Target: ${String(input.targetDate).trim()}`);
  }
  if (input.instructions != null && input.instructions.trim()) {
    lines.push(`Instructions: ${input.instructions.trim().slice(0, 200)}`);
  }
  return lines.join("\n");
}

/**
 * Update a Pearl workspace project (name, status, dates, instructions).
 * Find the id with list_projects or the chat's attached project.
 */
export default defineTool({
  approval: {
    request: once(),
    prompt: ({ input }) => formatUpdateProjectPrompt(input),
  },
  description:
    "Update a Pearl workspace project: name, instructions, status, " +
    "priority, start/target dates. Pass projectId or projectName. " +
    "Blocked in Plan mode. Does not write project Library files.",
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("update_project");
    }

    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to update a project for." };
    }
    const { userId } = auth;

    let projectId = input.projectId?.trim() || "";
    if (!projectId && input.projectName?.trim()) {
      const owned = await getProjectByName(userId, input.projectName.trim());
      if (!owned) {
        return { error: "Unknown project name. List projects and use its id." };
      }
      projectId = owned.id;
    }
    if (!projectId) {
      return { error: "Pass projectId or projectName." };
    }

    const existing = await getProject(userId, projectId);
    if (!existing) {
      return {
        error: "No project with that id. List projects first and use its id.",
      };
    }

    const hasPatch =
      input.name !== undefined ||
      input.instructions !== undefined ||
      input.status !== undefined ||
      input.priority !== undefined ||
      input.startDate !== undefined ||
      input.targetDate !== undefined;
    if (!hasPatch) {
      return { error: "Nothing to update — pass at least one field." };
    }

    try {
      const row = await updateProject(userId, projectId, {
        name: input.name,
        instructions: input.instructions,
        status: input.status,
        priority: input.priority,
        startDate: input.startDate,
        targetDate: input.targetDate,
      });
      if (!row) {
        return { error: "Could not update the project." };
      }
      return {
        id: row.id,
        name: row.name,
        status: row.status,
        priority: row.priority,
        startDate: row.startDate,
        targetDate: row.targetDate,
      };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Could not update the project.",
      };
    }
  },
  inputSchema: z.object({
    projectId: z.string().optional(),
    projectName: z.string().max(120).optional(),
    name: z.string().max(120).optional(),
    instructions: z.string().max(20_000).optional(),
    status: z.enum(PROJECT_STATUSES).optional(),
    priority: z.enum(PROJECT_PRIORITIES).optional(),
    startDate: z.string().nullable().optional(),
    targetDate: z.string().nullable().optional(),
  }),
  outputSchema: z.object({
    error: z.string().optional(),
    id: z.string().optional(),
    name: z.string().optional(),
    status: z.string().optional(),
    priority: z.string().optional(),
    startDate: z.string().nullable().optional(),
    targetDate: z.string().nullable().optional(),
  }),
});
