import { defineTool } from "eve/tools";
import { z } from "zod";

import {
  listProjectIssueCounts,
  listProjects,
} from "@/lib/db/projects";

import { requirePrincipalUser } from "#lib/principal.js";

/**
 * List Pearl workspace projects for the signed-in user.
 * Not Vercel/GitHub projects — those use connector tools.
 */
export default defineTool({
  description:
    "List the user's Pearl workspace projects (name, status, priority, " +
    "dates, open issue count). Not Vercel/GitHub projects — use " +
    "list_vercel_projects / GitHub tools for those. Use for \"what projects " +
    "do I have?\" / \"where am I across my work?\". For Library files on a " +
    "project use list_project_files / read_project_file. Never invent " +
    "project names or statuses.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return {
        status: "error" as const,
        error: "No signed-in user to list projects for.",
        projects: [] as const,
      };
    }

    try {
      const rows = await listProjects(auth.userId);
      const counts = await listProjectIssueCounts(
        auth.userId,
        rows.map((row) => row.id),
      );
      return {
        status: "ok" as const,
        projects: rows.map((row) => {
          const issue = counts.get(row.id);
          return {
            id: row.id,
            name: row.name,
            status: row.status,
            priority: row.priority,
            startDate: row.startDate,
            targetDate: row.targetDate,
            openIssueCount: issue?.openIssueCount ?? 0,
          };
        }),
      };
    } catch (cause) {
      return {
        status: "error" as const,
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list projects.",
        projects: [] as const,
      };
    }
  },
});
