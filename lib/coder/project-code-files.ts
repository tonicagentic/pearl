import { Readable } from "node:stream";
import { z } from "zod";

import { ProjectCodeError } from "./project-code-model.ts";
import { projectCodeWorkspace } from "./project-code-workspace.ts";
import { repoPath } from "./workspace-files.ts";

export const codeFilesQuery = z.strictObject({
  rootId: z.uuid(), action: z.enum(["list", "read", "diff"]),
  path: z.union([z.literal(""), z.literal("."), repoPath]),
}).refine(input => input.action === "list" || (input.path !== "" && input.path !== "."));

export const codeFilesWrite = z.strictObject({
  rootId: z.uuid(), path: repoPath, text: z.string().max(2_000_000),
  version: z.string().regex(/^[0-9a-f]{64}$/),
});

// Resolve with dirfd and O_NOFOLLOW so the file API cannot traverse symlinks
// made by processes in the VM. All editor instances take the same VM-local
// lock before comparison and atomic replace, even across app workers.
export const codeFilesProgram = String.raw`
import difflib, fcntl, hashlib, json, os, re, stat, subprocess, sys, uuid

limit = 2_000_000
dir_flags = os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY
file_flags = os.O_NOFOLLOW | os.O_RDONLY | os.O_NONBLOCK
root, kind = sys.argv[1:]
arg = json.load(sys.stdin)
action = arg["action"]
path = arg["path"]
parts = [] if path in ("", ".") else path.split("/")

def allowed(name):
    return bool(name) and not re.search(r"[\x00-\x1f\x7f\\\ud800-\udfff]", name) and not re.fullmatch(r"\.{1,2}|\.git|\.env(?:\..*)?", name, re.I)

def fd_at(path):
    fd = os.open("/", dir_flags)
    for part in path.split("/")[1:]:
        child = os.open(part, dir_flags, dir_fd=fd)
        os.close(fd)
        fd = child
    return fd

def contents(parent, name):
    with os.fdopen(os.open(name, file_flags, dir_fd=parent), "rb") as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode):
            sys.exit(4)
        if info.st_size > limit:
            sys.exit(5)
        data = source.read(limit + 1)
    if b"\x00" in data or len(data) > limit:
        sys.exit(5)
    return data, data.decode(), info

def emit(value):
    print(json.dumps(value))

def main():
    if not all(map(allowed, parts)):
        sys.exit(4)
    directory_parts = parts if action == "list" else parts[:-1]
    parent = fd_at(root + ("/" + "/".join(directory_parts) if directory_parts else ""))
    if action == "list":
        entries = []
        with os.scandir(parent) as listing:
            for entry in listing:
                if allowed(entry.name) and not entry.is_symlink() and (entry.is_dir() or entry.is_file()):
                    entries.append({"name": entry.name, "isDirectory": entry.is_dir()})
                    if len(entries) > 4000:
                        sys.exit(5)
        emit({"entries": sorted(entries, key=lambda x: (not x["isDirectory"], x["name"]))})
        return
    name = parts[-1]
    if action == "diff":
        if kind != "repo":
            emit({"text": ""})
            return
        try: _, worktree, _ = contents(parent, name)
        except FileNotFoundError: worktree = None
        # Git supplies only a committed blob. Read the worktree through
        # contents() above, so diff has the same no-symlink rule as read.
        os.fchdir(fd_at(root))
        gitenv = dict(os.environ, GIT_CONFIG_GLOBAL="/dev/null", GIT_CONFIG_NOSYSTEM="1")
        with subprocess.Popen(["git", "cat-file", "blob", "HEAD:" + path], env=gitenv,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as blob:
            data = blob.stdout.read(limit + 1)
            if len(data) > limit:
                blob.kill()
                sys.exit(5)
            previous = data.decode() if blob.wait() == 0 else None
        if previous is None and worktree is None:
            sys.exit(6)
        if previous is not None and "\x00" in previous:
            sys.exit(5)
        lines, length = [], 0
        for line in difflib.unified_diff((previous or "").splitlines(True), (worktree or "").splitlines(True),
                                         "a/" + path if previous is not None else "/dev/null",
                                         "b/" + path if worktree is not None else "/dev/null"):
            if not line.endswith("\n"):
                line += "\n\\ No newline at end of file\n"
            length += len(line.encode())
            if length > limit:
                sys.exit(5)
            lines.append(line)
        emit({"text": "".join(lines)})
        return
    if action == "read":
        data, text, _ = contents(parent, name)
        emit({"text": text, "version": hashlib.sha256(data).hexdigest()})
        return

    replacement = arg["text"].encode()
    if len(replacement) > limit or b"\x00" in replacement:
        sys.exit(5)
    lock_name = "/tmp/pearl-code-edit-" + hashlib.sha256((root + "/" + path).encode()).hexdigest()
    with os.fdopen(os.open(lock_name, os.O_CREAT | os.O_NOFOLLOW | os.O_RDWR | os.O_NONBLOCK, 0o600), "wb") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        data, _, info = contents(parent, name)
        if hashlib.sha256(data).hexdigest() != arg["version"]:
            sys.exit(3)
        temp_name = ".pearl-code-" + uuid.uuid4().hex
        fd = os.open(temp_name, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600, dir_fd=parent)
        try:
            with os.fdopen(fd, "wb") as output:
                output.write(replacement)
                os.fchmod(output.fileno(), info.st_mode & 0o777)
            current, _, current_info = contents(parent, name)
            if current != data or (current_info.st_dev, current_info.st_ino) != (info.st_dev, info.st_ino):
                sys.exit(3)
            os.replace(temp_name, name, src_dir_fd=parent, dst_dir_fd=parent)
        finally:
            try: os.unlink(temp_name, dir_fd=parent)
            except FileNotFoundError: pass
        emit({"version": hashlib.sha256(replacement).hexdigest()})

try:
    main()
except FileNotFoundError:
    sys.exit(6)
except (OSError, UnicodeError):
    sys.exit(4)
`;

export async function projectCodeFiles(
  scope: { userId: string; chatId: string },
  operation: z.infer<typeof codeFilesQuery> | (z.infer<typeof codeFilesWrite> & { action: "write" }),
  signal?: AbortSignal,
) {
  const checkout = await projectCodeWorkspace(scope, operation, signal);
  if (!checkout) throw new ProjectCodeError("Project Code session not found.", 404);
  const result = await checkout.sandbox.runCommand({
    cmd: "python3", args: ["-I", "-c", codeFilesProgram, checkout.dir, checkout.root.kind],
    stdin: Readable.from([Buffer.from(JSON.stringify(operation))]),
    signal, timeoutMs: 20_000,
  });
  if (result.exitCode === 3) throw new ProjectCodeError("File changed. Reload it before saving.", 409);
  if (result.exitCode === 5) throw new ProjectCodeError("The file or directory output is too large or not text.", 413);
  if (result.exitCode === 6) throw new ProjectCodeError("File or directory not found.", 404);
  if (result.exitCode !== 0) throw new ProjectCodeError("Open regular UTF-8 files or directories without symlinks.", 400);
  return JSON.parse(await result.stdout()) as
    { entries: Array<{ name: string; isDirectory: boolean }> } |
    { text: string; version?: string } | { version: string };
}
