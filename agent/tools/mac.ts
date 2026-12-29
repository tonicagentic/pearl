import { defineDynamic, defineTool, defineWorkflowTool, toolOutput, toolOutputPart, type ToolContext } from "eve/tools";
import { z } from "zod";

import { toolsAvailable } from "@/agent/lib/lane-state";
import { activeMacGrant, macModel } from "@/agent/lib/mac-access";
import { waitForMacOperation } from "@/agent/lib/mac-wait";
import { macPath } from "@/lib/mac-bridge/contract";
import { dispatchMacOperation, modelSeesImages, type MacToolOutput } from "@/lib/mac-bridge/dispatch";
import { takeMacImage } from "@/lib/mac-bridge/store";

const path = macPath.describe("Path inside the user's home folder. Relative paths start at the working folder; ~/ starts at home.");
const optionalPath = path.nullish();

function vision() {
  return modelSeesImages(macModel.get());
}

async function run(tool: string, input: Record<string, unknown>, ctx: ToolContext): Promise<MacToolOutput> {
  const access = activeMacGrant(ctx);
  if (!access) throw new Error("This Mac access requires a private, signed-in turn sent from the Mac.");
  return dispatchMacOperation({
    userId: access.userId, grantId: access.grant.id, sessionId: ctx.session.id, turnId: access.turnId,
    callId: ctx.callId, tool, input, signal: ctx.abortSignal, vision: vision(),
  });
}

async function withScreenshot(output: MacToolOutput) {
  const { screenshot, ...rest } = output;
  if (!screenshot) return toolOutput.json(output);
  const image = await takeMacImage(screenshot).catch(() => null);
  if (!image) return toolOutput.json({ ...rest, screenshotNote: "The screenshot is no longer available." });
  return toolOutput.content([
    toolOutputPart.text(JSON.stringify(rest)),
    toolOutputPart.file(image, { mediaType: "image/jpeg", filename: "mac-screen.jpg" }),
  ]);
}

const tools = {
  mac_list: defineTool({
    availableInSubagents: false,
    description: "List a folder on the user's Mac. Omit path for the working folder.",
    inputSchema: z.strictObject({ path: optionalPath, hidden: z.boolean().nullish() }),
    execute: (input, ctx) => run("mac_list", input, ctx),
  }),
  mac_search: defineTool({
    availableInSubagents: false,
    description: "Find files on the user's Mac by name, or search inside text files when contents is true.",
    inputSchema: z.strictObject({
      query: z.string().min(1).max(500), path: optionalPath, contents: z.boolean().nullish(),
    }),
    execute: (input, ctx) => run("mac_search", input, ctx),
  }),
  mac_read: defineTool({
    availableInSubagents: false,
    description: "Read up to 400 lines of a UTF-8 text file on the user's Mac. Returns a version for mac_write.",
    inputSchema: z.strictObject({ path, startLine: z.number().int().positive().nullish() }),
    execute: (input, ctx) => run("mac_read", input, ctx),
  }),
  mac_edit: defineTool({
    availableInSubagents: false,
    description: "Replace one unique, exact oldText in a file on the user's Mac. Omit oldText only to create a new file.",
    inputSchema: z.strictObject({
      path, oldText: z.string().min(1).max(100_000).nullish(), newText: z.string().max(100_000),
    }),
    execute: (input, ctx) => run("mac_edit", input, ctx),
  }),
  mac_write: defineTool({
    availableInSubagents: false,
    description: "Write a whole text file on the user's Mac. To replace an existing file, pass the version from mac_read.",
    inputSchema: z.strictObject({
      path, content: z.string().max(200_000), version: z.string().max(128).nullish(),
    }),
    execute: (input, ctx) => run("mac_write", input, ctx),
  }),
  mac_files: defineTool({
    availableInSubagents: false,
    description: "Create a folder, move, copy, or move an item to the Trash on the user's Mac. move and copy need destination. Trash asks the user.",
    inputSchema: z.strictObject({
      action: z.enum(["mkdir", "move", "copy", "trash"]), path, destination: optionalPath,
    }),
    execute: (input, ctx) => run("mac_files", input, ctx),
  }),
  mac_shell: defineTool({
    availableInSubagents: false,
    description: "Run a non-interactive shell command on the user's Mac in the working folder or cwd. The user approves commands on the Mac. Use for builds, tests, git, and installs.",
    inputSchema: z.strictObject({
      command: z.string().min(1).max(16_000), cwd: optionalPath,
      timeoutMs: z.number().int().min(1000).max(600_000).nullish(),
    }),
    execute: (input, ctx) => run("mac_shell", input, ctx),
  }),
  mac_computer: defineTool({
    availableInSubagents: false,
    description: "See and control apps on the user's Mac. Start with apps, then screenshot or inspect an app. " +
      "Coordinates are pixels in the latest screenshot. Prefer press with an elementId from inspect. " +
      "key takes a chord such as cmd+s or return. Inspect or screenshot again to see the result of an action.",
    inputSchema: z.strictObject({
      action: z.enum(["apps", "open", "screenshot", "inspect", "press", "click", "type", "key", "scroll"]),
      app: z.string().min(1).max(200).nullish().describe("App name or bundle id."),
      elementId: z.number().int().nonnegative().nullish(),
      x: z.number().nonnegative().nullish(),
      y: z.number().nonnegative().nullish(),
      double: z.boolean().nullish(),
      text: z.string().max(5_000).nullish(),
      key: z.string().min(1).max(60).nullish(),
      deltaY: z.number().int().min(-5000).max(5000).nullish(),
    }),
    execute: (input, ctx) => run("mac_computer", { ...input, vision: vision() }, ctx),
    toModelOutput: withScreenshot,
  }),
};

const macWait = defineWorkflowTool({
  availableInSubagents: false,
  description: "Keep waiting for a pending Mac operation and return its result.",
  inputSchema: z.strictObject({ operationId: z.uuid() }),
  execute: waitForMacOperation,
  toModelOutput: withScreenshot,
});

const group = { ...tools, mac_wait: macWait };

export default defineDynamic(ctx => (activeMacGrant(ctx) && toolsAvailable() ? group : null));
