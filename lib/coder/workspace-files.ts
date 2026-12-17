import { Readable } from "node:stream";
import type { ToolContext } from "eve/tools";
import { z } from "zod";

import { withFileLock } from "@/lib/agent/file-mutex";
import { scrubSecrets } from "@/lib/workbench/approvals";
import { CODE_REPO_DIR, getCodeWorkspace } from "./workspace.ts";

export const repoPath = z.string().min(1).max(1024)
  .refine(path => !/[\u0000-\u001f\\]/.test(path) &&
    path.split("/").every(part => part && !/^(\.{1,2}|\.git|\.env(?:\..*)?)$/i.test(part)),
  "Use a relative repo path, without traversal, .git or dotenv files.");

type FileInput = { repo: string; path: string } & (
  | { startLine?: number | null }
  | { oldText?: string | null; newText: string }
);

// Resolve every component inside the VM without following symlinks (including
// dangling ones). Read and verify the old text in the same invocation that
// atomically replaces the file. No model-supplied text becomes shell code.
const fileOperation = String.raw`
import json, os, stat, sys, uuid
arg = json.load(sys.stdin)
parts = arg["path"].split("/")
write = "newText" in arg
create = write and arg.get("oldText") is None
directory = os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY
parent = os.open(sys.argv[1], directory)
for part in parts[:-1]:
    if create:
        try: os.mkdir(part, dir_fd=parent)
        except FileExistsError: pass
    child = os.open(part, directory, dir_fd=parent)
    os.close(parent)
    parent = child
name = parts[-1]
if create:
    with open(os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644, dir_fd=parent), "wb") as out:
        out.write(arg["newText"].encode())
    sys.exit(0)
fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
info = os.fstat(fd)
if not stat.S_ISREG(info.st_mode) or info.st_size > 2000000: sys.exit(2)
with open(fd, "rb") as source:
    text = source.read().decode()
if "\0" in text: sys.exit(2)
if not write:
    start = (arg.get("startLine") or 1) - 1
    lines = text.splitlines(True)
    page = "".join(lines[start:start+400])
    print(json.dumps({"text": page[:32000], "truncated": len(page) > 32000 or len(lines) > start+400}))
    sys.exit(0)
old = arg["oldText"]
if text.count(old) != 1: sys.exit(3)
temp = ".pearl-" + uuid.uuid4().hex
with open(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=parent), "wb") as out:
    out.write(text.replace(old, arg["newText"], 1).encode())
    os.fchmod(out.fileno(), info.st_mode & 0o777)
os.replace(temp, name, src_dir_fd=parent, dst_dir_fd=parent)
`;

export async function repoFile(ctx: ToolContext, input: FileInput) {
  const path = repoPath.parse(input.path);
  const sandbox = await getCodeWorkspace(ctx, input.repo);
  return withFileLock(`${sandbox.name}:${path}`, async () => {
    const result = await sandbox.runCommand({
      cmd: "python3", args: ["-I", "-c", fileOperation, CODE_REPO_DIR],
      stdin: Readable.from([Buffer.from(JSON.stringify(input))]),
      signal: ctx.abortSignal, timeoutMs: 15_000,
    });
    if (result.exitCode === 3) throw new Error("oldText must match exactly once. Reread the file.");
    if (result.exitCode !== 0) {
      throw new Error("Check path and file mode. Use regular UTF-8 files up to 2 MB, no symlinks; create requires a new file.");
    }
    if ("newText" in input) return { status: "ok", path };
    const { text, truncated } = JSON.parse(await result.stdout()) as { text: string; truncated: boolean };
    return { status: "ok", path, text: scrubSecrets(text.slice(0, 32_000)), truncated };
  });
}

export async function repoCommand(ctx: ToolContext, repo: string, command: string, timeoutMs = 120_000) {
  // Route common mistakes to the approval tools. The boundary is the VM's
  // unauthenticated baseline, not trying to parse arbitrary shell syntax.
  if (/\bgit\s+(?:fetch|pull)\b/i.test(command)) {
    throw new Error("Use repo_sync to fetch and merge the base branch. repo_shell has no GitHub credentials.");
  }
  if (/\b(?:git\s+push|gh\s+pr\s+(?:create|merge)|gh\s+auth\s+login)\b/i.test(command)) {
    throw new Error("Use repo_push, repo_draft_pr or merge_pr for GitHub writes.");
  }
  const sandbox = await getCodeWorkspace(ctx, repo);
  // Bound logs before the SDK buffers them. Preserve the command's exit code.
  const result = await sandbox.runCommand({
    cmd: "bash", cwd: CODE_REPO_DIR,
    args: ["-c", 'bash -c "$1" 2>&1 | tail -c 32001; exit "${PIPESTATUS[0]}"', "repo", command],
    env: { GIT_TERMINAL_PROMPT: "0" }, signal: ctx.abortSignal, timeoutMs,
  });
  const text = await result.stdout();
  return { exitCode: result.exitCode, output: scrubSecrets(text.slice(-32_000)), truncated: text.length > 32_000 };
}
