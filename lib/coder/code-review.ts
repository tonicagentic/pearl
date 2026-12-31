import { Readable } from "node:stream";
import type { Sandbox } from "@vercel/sandbox";
import { z } from "zod";
import { ProjectCodeError } from "./project-code-model.ts";
import { repoPath } from "./workspace-files.ts";

const version = z.string().regex(/^[0-9a-f]{64}$/);
const target = { rootId: z.uuid(), version };
const text = z.string().trim().min(1).max(16_000).refine(value => !value.includes("\0"));
export const codeAction = z.discriminatedUnion("action", [
  z.strictObject({ ...target, action: z.literal("stage"), path: repoPath }),
  z.strictObject({ ...target, action: z.literal("unstage"), path: repoPath }),
  z.strictObject({ ...target, action: z.literal("commit"), message: text }),
  z.strictObject({ ...target, action: z.literal("run"), command: text }),
  z.strictObject({ ...target, action: z.literal("cancel"), runId: z.uuid() }),
]);
export const codeQuery = z.strictObject({
  rootId: z.uuid(), action: z.enum(["changes", "diff", "events"]).default("changes"),
  version: version.optional(), path: repoPath.optional(), staged: z.enum(["true", "false"]).optional(),
  cursor: z.coerce.number().int().min(0).max(2_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(200),
  runId: z.uuid().optional(),
}).refine(q => q.action === "events" ? !!q.runId : q.action !== "diff" || !!q.path);

// Do the comparison and mutation under one VM-local lock, including across
// web workers. Porcelain alone misses edits to an already dirty file. Hash
// the staged object ids, HEAD, branch and dirty bytes (including untracked).
export const reviewProgram = String.raw`
import fcntl, hashlib, json, os, re, stat, subprocess, sys

arg = json.load(sys.stdin)
action = arg["action"]
root, kind = sys.argv[1:]
if os.path.realpath(root) != root: sys.exit(4)
os.chdir(root)
lock = os.open(".", os.O_RDONLY | os.O_DIRECTORY)
fcntl.flock(lock, fcntl.LOCK_EX)
env = dict(os.environ, GIT_LITERAL_PATHSPECS="1", GIT_CONFIG_NOSYSTEM="1",
           GIT_CONFIG_GLOBAL="/dev/null", GIT_TERMINAL_PROMPT="0")

def git(*args, ok=(0,)):
    cmd = ["git", "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false",
           "-c", "user.name=Pearl", "-c", "user.email=pearl@users.noreply.github.com", *args]
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env) as proc:
        out = proc.stdout.read(2_000_001)
        if len(out) > 2_000_000:
            proc.kill()
            sys.exit(5)
        if proc.wait() not in ok: sys.exit(4)
        return out

def allowed(path):
    return len(path) <= 1024 and not re.search(r"[\x00-\x1f\x7f\\]", path) and all(
        p and not re.fullmatch(r"\.{1,2}|\.git|\.env(?:\..*)?", p, re.I) for p in path.split("/"))

def snapshot():
    digest = hashlib.sha256(root.encode())
    changes = []
    branch = head = ""
    if kind == "repo":
        if os.path.realpath(".git") != os.path.join(root, ".git"): sys.exit(4)
        head = git("rev-parse", "--verify", "HEAD").strip().decode()
        branch = git("branch", "--show-current").strip().decode()
        status = git("status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all")
        for part in (head.encode(), branch.encode(), git("ls-files", "--stage", "-z"), status):
            digest.update(hashlib.sha256(part).digest())
        remaining = 64 * 1024 * 1024
        for item in status.split(b"\0"):
            if not item: continue
            x, y = item[:2].decode()
            path = item[3:].decode()
            if not allowed(path):
                if x not in (" ", "?") and action == "commit": sys.exit(4)
                continue
            if x not in (" ", "?"):
                changes.append(dict(path=path, status=x, staged=True))
            if y == " ": continue
            changes.append(dict(path=path, status=y, staged=False))
            if os.path.realpath(os.path.dirname(path) or ".") != os.path.dirname(os.path.abspath(path)): sys.exit(4)
            try: info = os.lstat(path)
            except FileNotFoundError: continue
            digest.update(str(info.st_mode).encode())
            if stat.S_ISLNK(info.st_mode):
                digest.update(os.readlink(os.fsencode(path)))
            elif stat.S_ISREG(info.st_mode):
                with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
                    file_hash = hashlib.sha256()
                    while True:
                        data = f.read(65536)
                        if not data: break
                        remaining -= len(data)
                        if remaining < 0: sys.exit(5)
                        file_hash.update(data)
                    digest.update(file_hash.digest())
    offset, limit = arg.get("cursor", 0), arg.get("limit", 200)
    return dict(branch=branch, head=head, version=digest.hexdigest(),
                changes=changes[offset:offset+limit],
                nextCursor=offset+limit if offset+limit < len(changes) else None), changes

state, changes = snapshot()
if arg.get("version") and state["version"] != arg["version"]: sys.exit(3)
if action not in ("changes", "run", "events") and kind != "repo": sys.exit(4)
if action in ("diff", "stage", "unstage"):
    path = arg["path"]
    staged = action == "unstage" or arg.get("staged") == "true"
    entry = next((c for c in changes if c["path"] == path and c["staged"] == staged), None)
    if not entry: sys.exit(3)
    if action == "diff":
        opts = ["diff", "--no-ext-diff", "--no-textconv", "--no-color"]
        if entry["status"] == "?":
            if not stat.S_ISREG(os.lstat(path).st_mode): sys.exit(4)
            diff = git(*opts, "--no-index", "--", "/dev/null", path, ok=(0,1))
        else:
            diff = git(*opts, *(["--cached"] if staged else []), "--", path)
        lines = diff.decode(errors="replace").splitlines(True)
        start, limit = arg["cursor"], arg["limit"]
        state.update(text="".join(lines[start:start+limit]), changes=[],
                     nextCursor=start+limit if start+limit < len(lines) else None)
    elif action == "stage":
        git("add", "--", path)
    else:
        git("restore", "--staged", "--", path)
elif action == "commit":
    if not state["branch"] or not any(c["staged"] for c in changes): sys.exit(4)
    git("commit", "--no-gpg-sign", "-m", arg["message"])
if action in ("stage", "unstage", "commit"): state, _ = snapshot()
print(json.dumps(state))
`;

export async function reviewCheckout(
  checkout: { sandbox: Sandbox; dir: string; root: { kind: string } },
  operation: z.infer<typeof codeQuery> | z.infer<typeof codeAction>, signal?: AbortSignal,
) {
  const result = await checkout.sandbox.runCommand({
    cmd: "python3", args: ["-I", "-c", reviewProgram, checkout.dir, checkout.root.kind],
    stdin: Readable.from([Buffer.from(JSON.stringify(operation))]), timeoutMs: 30_000, signal,
  });
  if (result.exitCode === 3) throw new ProjectCodeError("Checkout changed. Refresh before continuing.", 409);
  if (result.exitCode === 5) throw new ProjectCodeError("This checkout or diff is too large to review.", 413);
  if (result.exitCode !== 0) throw new ProjectCodeError("Git could not complete this operation. Check the branch, index and conflicts.", 409);
  return JSON.parse(await result.stdout()) as {
    branch: string; head: string; version: string;
    changes: { path: string; status: string; staged: boolean }[]; text?: string; nextCursor: number | null;
  };
}
