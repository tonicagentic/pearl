import { defineTool } from "eve/tools";
import { writeFile } from "eve/tools/write_file";
import { houseLint } from "../lib/house-lint.ts";
import { isDesignFilePath } from "../lib/design-files.ts";
import { fileToolResult, withWorkspaceFile } from "../lib/sandbox-workspace.ts";
import { persistAgentFile } from "@/lib/agent/persist-agent-file";
import {
  appSourceBlockedMessage,
  isAppSourcePath,
} from "@/lib/agent/writing-sandbox-paths";
import { isEphemeralTurn, isPlanMode, planModeBlocked } from "../lib/turn-context.ts";

export { persistAgentFile } from "@/lib/agent/persist-agent-file";

// Sandbox-persistent but session-bound: eve's built-in write_file writes into
// the durable session sandbox, which is gone once the session ends. This
// override keeps the built-in behavior and mirrors every write into Postgres
// so the chat UI can render the file and future sessions can re-seed it.
//
// Once the overwrite check passes, persistence is best-effort.
export default defineTool({
  ...writeFile,
  async execute(input, ctx) {
    if (isPlanMode()) {
      throw new Error(planModeBlocked("write_file").error);
    }
    if (isAppSourcePath(input.filePath)) {
      throw new Error(appSourceBlockedMessage(input.filePath));
    }
    // Hydrate before eve checks existence, so an unread durable file isn't
    // mistaken for a new file and silently overwritten.
    return withWorkspaceFile(ctx, input.filePath, async () => {
      const outcome = await fileToolResult(await writeFile.execute(input, ctx));

      const persistence = isEphemeralTurn()
        ? { persisted: false }
        : await persistAgentFile(ctx, outcome.path, input.content);

      // House mechanical rules apply to prose drafts only. Design source
      // (.html, .svg, .mmd, .scene.json) skips lint so CSS and markup are not
      // scored as writing.
      const lint = isDesignFilePath(outcome.path)
        ? []
        : houseLint(input.content);
      return { ...outcome, ...persistence, lint };
    });
  },
});
