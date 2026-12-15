import { defineTool } from "eve/tools";
import { z } from "zod";
import { artifactKey, artifactSandboxPath } from "../lib/artifacts.ts";
import { withWorkspaceFile } from "../lib/sandbox-workspace.ts";

export default defineTool({
  deferred: true,
  description:
    "Restore one stored artifact for shell or other workspace tools. " +
    "read_file restores missing files automatically. Existing workspace " +
    "files are never replaced. Pass a pathname from list_artifacts.",
  async execute({ pathname, toPath }, ctx) {
    const key = artifactKey(ctx.session.auth.current, pathname);
    const source = key && artifactSandboxPath(key);
    if (!source) {
      return {
        error:
          "No signed-in principal to restore artifacts for, or the pathname is not a usable artifact name.",
        success: false,
      };
    }

    const destination = toPath ?? source;
    try {
      return await withWorkspaceFile(
        ctx,
        destination,
        async ({ path, status }) => {
          if (status === "restored" || (status === "present" && path === source)) {
            return { path, success: true };
          }
          return {
            error: status === "present"
              ? `Destination ${path} already exists. Choose another path.`
              : `Cannot restore ${source} to ${path}. Check the artifact and workspace path.`,
            success: false,
          };
        },
        pathname,
      );
    } catch (error) {
      return {
        error: `Could not restore ${destination}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        success: false,
      };
    }
  },
  inputSchema: z.object({
    pathname: z
      .string()
      .min(1)
      .describe(
        "Stored artifact pathname from list_artifacts, e.g. artifacts/<scope>/migration.md — a bare slug or /workspace path also works."
      ),
    toPath: z
      .string()
      .optional()
      .describe(
        "Optional unused path under /workspace. Defaults to the artifact's relative path under /workspace."
      ),
  }),
  outputSchema: z.object({
    error: z.string().optional(),
    path: z.string().optional(),
    success: z.boolean(),
  }),
});
