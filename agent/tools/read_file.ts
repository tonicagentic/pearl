import { defineTool } from "eve/tools";
import { readFile } from "eve/tools/read_file";
import { fileToolResult, withWorkspaceFile } from "../lib/sandbox-workspace.ts";

// Keep eve's paging, media output and read stamp. A restore alone must
// never count as the model having read the file before an overwrite.
export default defineTool({
  ...readFile,
  async execute(input, ctx) {
    return withWorkspaceFile(ctx, input.filePath, async () =>
      fileToolResult(await readFile.execute(input, ctx)),
    );
  },
});
