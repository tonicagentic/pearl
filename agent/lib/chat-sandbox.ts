import { createHash, randomUUID } from "node:crypto";
import {
  cp,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative, sep } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

import {
  defineSandboxProvider,
  SANDBOX_AGENT_ENV,
  SandboxSessionGoneError,
  type SandboxConnection,
  type SandboxProviderImplementation,
  type SandboxSessionContext,
  type SandboxSessionEndOptions,
} from "eve/sandbox/provider";
import { ReadWriteFs, Sandbox, defineCommand } from "just-bash";

const WORKSPACE_ROOT = "/workspace";
const CACHE_ROOT = join(tmpdir(), "pearl-chat-sandbox");
const CHECKPOINT_PREFIX = "chat-sandbox";

export type ChatSandboxOptions = {
  readonly skillsRoot?: string;
};

export type ChatSandboxArtifact = {
  readonly templateKey: string;
  readonly version: 1;
};

export type ChatSandboxState = {
  readonly sessionKey: string;
  readonly version: 1;
};

type LiveSandbox = {
  readonly fs: ReadWriteFs;
  readonly rootPath: string;
  readonly sandbox: Sandbox;
  stopped: boolean;
};

type ArchiveFile = {
  readonly content: string;
  readonly path: string;
};

type Archive = {
  readonly files: readonly ArchiveFile[];
  readonly version: 1;
};

type BlobStore = {
  deletePrivateBlobs(pathnames: readonly string[]): Promise<void>;
  putPrivateBlob(
    pathname: string,
    body: Buffer,
    options: {
      readonly addRandomSuffix?: boolean;
      readonly allowOverwrite?: boolean;
      readonly contentType?: string;
      readonly signGet?: boolean;
    },
  ): Promise<unknown>;
  readPrivateBlobBytes(pathname: string): Promise<Uint8Array | null>;
};

export const ChatSandbox = defineSandboxProvider({
  name: "pearl-chat",
  environment(options: ChatSandboxOptions) {
    return createChatSandboxImplementation(options);
  },
});

export function createChatSandboxImplementation(
  options: ChatSandboxOptions = {},
): SandboxProviderImplementation<
  undefined,
  ChatSandboxArtifact,
  ChatSandboxState,
  {}
> {
  const skillsRoot = options.skillsRoot ?? "agent/skills";

  return {
    toolSessions: true,
    async prepare(ctx) {
      const templateKey = ctx
        .templateKey({ skillsRoot, version: 1 })
        .slice(0, 24);
      const templateRoot = templatePath(templateKey);
      if (await pathExists(templateRoot)) {
        ctx.log("reusing cached chat sandbox template");
        return { templateKey, version: 1 };
      }

      const staging = `${templateRoot}.${randomUUID()}.tmp`;
      const live = await openLiveSandbox(staging);
      try {
        await ctx.populate(connect(live));
        await stopLive(live);
        await publishDirectory(staging, templateRoot);
      } finally {
        await stopLive(live).catch(() => undefined);
        await rm(staging, { force: true, recursive: true });
      }
      return { templateKey, version: 1 };
    },
    async start(ctx, _options, artifact) {
      const prepared = requireArtifact(artifact);
      const sessionKey = sessionKeyFor(ctx.session.id);
      const rootPath = sessionPath(sessionKey);
      if (!(await pathExists(rootPath))) {
        const restored = await restoreCheckpoint(sessionKey, rootPath);
        if (!restored) {
          await copyDirectoryAtomically(
            await ensureTemplate(ctx, prepared, skillsRoot),
            rootPath,
          );
        }
      }
      return {
        connection: await connectSession(rootPath, sessionKey),
        state: { sessionKey, version: 1 },
      };
    },
    async resume(ctx, _artifact, state) {
      const recorded = requireState(state, ctx.session.id);
      const rootPath = sessionPath(recorded.sessionKey);
      if (!(await pathExists(rootPath))) {
        const restored = await restoreCheckpoint(recorded.sessionKey, rootPath);
        if (!restored) {
          throw new SandboxSessionGoneError(
            `Chat sandbox "${recorded.sessionKey}" is gone.`,
          );
        }
      }
      return await connectSession(rootPath, recorded.sessionKey);
    },
    async onSessionEnd(
      ctx: SandboxSessionContext,
      state: ChatSandboxState | null,
      _options: SandboxSessionEndOptions,
    ) {
      const sessionKey = state?.sessionKey ?? sessionKeyFor(ctx.session.id);
      await rm(sessionPath(sessionKey), { force: true, recursive: true });
      await deleteCheckpoint(sessionKey);
    },
  };
}

async function connectSession(
  rootPath: string,
  sessionKey: string,
): Promise<SandboxConnection> {
  const live = await openLiveSandbox(rootPath);
  const connection = connect(live);
  return {
    ...connection,
    async close() {
      await stopLive(live);
      await saveCheckpoint(sessionKey, rootPath);
    },
  };
}

function connect(live: LiveSandbox): SandboxConnection {
  return {
    workspaceRoot: WORKSPACE_ROOT,
    async spawn(options) {
      if (options.signal?.aborted) {
        throw new DOMException("The operation was aborted.", "AbortError");
      }
      if (options.stdin === true) {
        throw new Error("The chat sandbox does not support stdin on spawn.");
      }
      const command = await live.sandbox.runCommand({
        args: [
          `( cd ${shellQuote(options.workingDirectory)} && {\n${options.command}\n} )`,
        ],
        cmd: "eval",
        detached: true,
        env: { ...SANDBOX_AGENT_ENV, ...options.env },
        signal: options.signal,
      });
      return adaptCommand(command, options.signal);
    },
    async readFile({ path }) {
      try {
        return await live.fs.readFileBuffer(path);
      } catch (error) {
        if (!(await live.fs.exists(path))) return null;
        throw error;
      }
    },
    async writeFiles({ files }) {
      for (const file of files) {
        await live.fs.mkdir(posix.dirname(file.path), { recursive: true });
        await live.fs.writeFile(file.path, file.content);
      }
    },
    async removePath(options) {
      await live.fs.rm(options.path, {
        force: options.force,
        recursive: options.recursive,
      });
    },
    async stop() {
      await stopLive(live);
    },
  };
}

async function openLiveSandbox(rootPath: string): Promise<LiveSandbox> {
  const fsRoot = join(rootPath, "fs");
  await mkdir(fsRoot, { recursive: true });
  const fs = new ReadWriteFs({
    allowSymlinks: true,
    maxFileReadSize: Number.MAX_SAFE_INTEGER,
    root: fsRoot,
  });
  await fs.mkdir(WORKSPACE_ROOT, { recursive: true });
  const metadata = await readMetadata(rootPath);
  const sandbox = await Sandbox.create({
    cwd: WORKSPACE_ROOT,
    customCommands: [
      defineCommand("realpath", async (args, ctx) => {
        const target = args.at(-1);
        if (
          args.length !== 4 ||
          args[0] !== "-e" ||
          args[1] !== "-z" ||
          args[2] !== "--" ||
          !target
        ) {
          return {
            exitCode: 2,
            stderr: "realpath: expected -e -z -- path",
            stdout: "",
          };
        }
        try {
          const resolved = await ctx.fs.realpath(target);
          await ctx.fs.stat(resolved);
          return { exitCode: 0, stderr: "", stdout: `${resolved}\0` };
        } catch (error) {
          return {
            exitCode: 1,
            stderr: `realpath: ${String(error)}`,
            stdout: "",
          };
        }
      }),
    ],
    env: metadata?.env,
    fs,
    network: { dangerouslyAllowFullInternetAccess: true },
  });
  return { fs, rootPath, sandbox, stopped: false };
}

async function stopLive(live: LiveSandbox): Promise<void> {
  if (live.stopped) return;
  live.stopped = true;
  await captureMetadata(live);
  await live.sandbox.stop();
}

async function ensureTemplate(
  ctx: SandboxSessionContext,
  artifact: ChatSandboxArtifact,
  skillsRoot: string,
): Promise<string> {
  const templateRoot = templatePath(artifact.templateKey);
  if (await pathExists(templateRoot)) return templateRoot;

  const localPrepared = join(
    ctx.storagePath,
    "pearl-chat",
    "templates",
    artifact.templateKey,
  );
  if (await pathExists(localPrepared)) {
    await copyDirectoryAtomically(localPrepared, templateRoot);
    return templateRoot;
  }

  const staging = `${templateRoot}.${randomUUID()}.tmp`;
  const live = await openLiveSandbox(staging);
  try {
    await seedRuntimeTemplate(live, ctx, skillsRoot);
    await stopLive(live);
    await publishDirectory(staging, templateRoot);
  } finally {
    await stopLive(live).catch(() => undefined);
    await rm(staging, { force: true, recursive: true });
  }
  return templateRoot;
}

async function seedRuntimeTemplate(
  live: LiveSandbox,
  ctx: SandboxSessionContext,
  skillsRoot: string,
): Promise<void> {
  const compiledRoot = ctx.resolveProjectPath(
    join(".eve/compile/workspace-resources", resourceNodeIdFor(skillsRoot)),
  );
  const compiledSkills = join(compiledRoot, "skills");
  const compiledWorkspace = join(compiledRoot, "workspace");
  const diskSkills = ctx.resolveProjectPath(skillsRoot);
  const diskWorkspace = ctx.resolveProjectPath(
    skillsRoot === "agent/skills"
      ? "agent/sandbox/workspace"
      : skillsRoot.replace(/\/skills$/, "/sandbox/workspace"),
  );

  if (await pathExists(compiledSkills)) {
    await copyHostTree(compiledSkills, live, "/.agents/skills");
  } else if (await pathExists(diskSkills)) {
    await copyHostTree(diskSkills, live, "/.agents/skills");
  }

  if (await pathExists(compiledWorkspace)) {
    await copyHostTree(compiledWorkspace, live, WORKSPACE_ROOT);
  } else if (await pathExists(diskWorkspace)) {
    await copyHostTree(diskWorkspace, live, WORKSPACE_ROOT);
  }
}

async function copyHostTree(
  sourceDir: string,
  live: LiveSandbox,
  destinationRoot: string,
): Promise<void> {
  await live.fs.mkdir(destinationRoot, { recursive: true });
  for (const file of await listFiles(sourceDir)) {
    const relativePath = relative(sourceDir, file).split(sep).join("/");
    const destination = posix.join(destinationRoot, relativePath);
    await live.fs.mkdir(posix.dirname(destination), { recursive: true });
    await live.fs.writeFile(destination, await readFile(file));
  }
}

async function publishDirectory(
  source: string,
  destination: string,
): Promise<void> {
  await mkdir(dirname(destination), { recursive: true });
  try {
    await rename(source, destination);
  } catch (error) {
    if (await pathExists(destination)) return;
    throw error;
  }
}

async function copyDirectoryAtomically(
  source: string,
  destination: string,
): Promise<void> {
  if (await pathExists(destination)) return;
  const staging = `${destination}.${randomUUID()}.tmp`;
  await rm(staging, { force: true, recursive: true });
  await mkdir(dirname(destination), { recursive: true });
  try {
    await cp(source, staging, { recursive: true, verbatimSymlinks: true });
    await publishDirectory(staging, destination);
  } finally {
    await rm(staging, { force: true, recursive: true });
  }
}

async function saveCheckpoint(
  sessionKey: string,
  rootPath: string,
): Promise<void> {
  if (!blobConfigured()) return;
  const blob = await loadBlobStore();
  const archive = await packDirectory(rootPath);
  await blob.putPrivateBlob(checkpointPath(sessionKey), archive, {
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/gzip",
    signGet: false,
  });
}

async function restoreCheckpoint(
  sessionKey: string,
  rootPath: string,
): Promise<boolean> {
  if (!blobConfigured()) return false;
  try {
    const blob = await loadBlobStore();
    const bytes = await blob.readPrivateBlobBytes(checkpointPath(sessionKey));
    if (!bytes) return false;
    await unpackDirectory(bytes, rootPath);
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}

async function deleteCheckpoint(sessionKey: string): Promise<void> {
  if (!blobConfigured()) return;
  const blob = await loadBlobStore();
  await blob.deletePrivateBlobs([checkpointPath(sessionKey)]);
}

async function loadBlobStore(): Promise<BlobStore> {
  return await import("@/lib/blob/private");
}

async function packDirectory(rootPath: string): Promise<Buffer> {
  const files: ArchiveFile[] = [];
  for (const file of await listFiles(rootPath)) {
    files.push({
      content: (await readFile(file)).toString("base64"),
      path: relative(rootPath, file).split(sep).join("/"),
    });
  }
  const archive: Archive = { files, version: 1 };
  return gzipSync(Buffer.from(JSON.stringify(archive)));
}

async function unpackDirectory(
  bytes: Uint8Array,
  rootPath: string,
): Promise<void> {
  const parsed = JSON.parse(gunzipSync(bytes).toString("utf8")) as Archive;
  if (parsed.version !== 1 || !Array.isArray(parsed.files)) {
    throw new Error("Chat sandbox checkpoint is invalid.");
  }
  const staging = `${rootPath}.${randomUUID()}.tmp`;
  await rm(staging, { force: true, recursive: true });
  await mkdir(staging, { recursive: true });
  try {
    for (const file of parsed.files) {
      if (
        typeof file?.path !== "string" ||
        file.path.includes("..") ||
        file.path.startsWith("/")
      ) {
        throw new Error("Chat sandbox checkpoint is invalid.");
      }
      const destination = join(staging, file.path);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, Buffer.from(file.content, "base64"));
    }
    await publishDirectory(staging, rootPath);
  } finally {
    await rm(staging, { force: true, recursive: true });
  }
}

async function listFiles(rootPath: string): Promise<string[]> {
  const entries = await readdir(rootPath, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(rootPath, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(path)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

async function captureMetadata(live: LiveSandbox): Promise<void> {
  await mkdir(live.rootPath, { recursive: true });
  await writeFile(
    join(live.rootPath, "metadata.json"),
    `${JSON.stringify({ env: live.sandbox.bashEnvInstance.getEnv(), version: 1 }, null, 2)}\n`,
  );
}

async function readMetadata(
  rootPath: string,
): Promise<{ env: Record<string, string>; version: 1 } | null> {
  try {
    const parsed = JSON.parse(
      await readFile(join(rootPath, "metadata.json"), "utf8"),
    ) as { env?: unknown; version?: unknown };
    if (parsed.version !== 1 || !isStringRecord(parsed.env)) return null;
    return { env: parsed.env, version: 1 };
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

function adaptCommand(
  command: {
    kill(): Promise<void>;
    logs(): AsyncGenerator<{ data: string; type: "stdout" | "stderr" }>;
    wait(): Promise<{ exitCode: number }>;
  },
  signal?: AbortSignal,
) {
  const stdout = createOutputChannel();
  const stderr = createOutputChannel();
  const channels = { stderr, stdout };
  const pump = (async () => {
    try {
      for await (const chunk of command.logs()) {
        channels[chunk.type].enqueue(Buffer.from(chunk.data));
      }
      stdout.close();
      stderr.close();
    } catch (error) {
      const reason = signal?.aborted ? signal.reason : error;
      stdout.error(reason);
      stderr.error(reason);
      throw reason;
    }
  })();
  const kill = () => command.kill();
  const onAbort = () => void kill().catch(() => undefined);
  if (signal?.aborted) onAbort();
  else signal?.addEventListener("abort", onAbort, { once: true });
  return {
    stderr: stderr.stream,
    stdout: stdout.stream,
    async wait() {
      const result = await command.wait();
      signal?.removeEventListener("abort", onAbort);
      await pump;
      return { exitCode: result.exitCode };
    },
    kill,
  };
}

function createOutputChannel() {
  let closed = false;
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  return {
    stream: new ReadableStream<Uint8Array>({
      start(next) {
        controller = next;
      },
      cancel() {
        closed = true;
      },
    }),
    close() {
      if (closed) return;
      closed = true;
      controller?.close();
    },
    enqueue(chunk: Uint8Array) {
      if (!closed) controller?.enqueue(chunk);
    },
    error(reason: unknown) {
      if (closed) return;
      closed = true;
      controller?.error(reason);
    },
  };
}

function requireArtifact(artifact: ChatSandboxArtifact): ChatSandboxArtifact {
  if (
    !artifact ||
    artifact.version !== 1 ||
    typeof artifact.templateKey !== "string"
  ) {
    throw new Error("Invalid prepared chat sandbox artifact.");
  }
  return artifact;
}

function requireState(
  state: ChatSandboxState,
  sessionId: string,
): ChatSandboxState {
  if (!state || state.version !== 1 || typeof state.sessionKey !== "string") {
    throw new Error("Invalid chat sandbox session state.");
  }
  if (state.sessionKey !== sessionKeyFor(sessionId)) {
    throw new Error("Chat sandbox session state does not match this session.");
  }
  return state;
}

function resourceNodeIdFor(skillsRoot: string): string {
  const match = /^agent\/subagents\/([^/]+)\/skills$/.exec(skillsRoot);
  return match ? `subagents%2F${match[1]}` : "__root__";
}

function templatePath(templateKey: string): string {
  return join(CACHE_ROOT, "templates", templateKey);
}

function sessionPath(sessionKey: string): string {
  return join(CACHE_ROOT, "sessions", sessionKey);
}

function sessionKeyFor(sessionId: string): string {
  return createHash("sha256").update(sessionId).digest("hex").slice(0, 24);
}

function checkpointPath(sessionKey: string): string {
  return `${CHECKPOINT_PREFIX}/${sessionKey}.json.gz`;
}

function blobConfigured(): boolean {
  return Boolean(
    process.env.BLOB_STORE_ID?.trim() ||
      process.env.BLOB_READ_WRITE_TOKEN?.trim(),
  );
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}

function isNotFound(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT",
  );
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    Object.values(value as Record<string, unknown>).every(
      (entry) => typeof entry === "string",
    )
  );
}

export { CACHE_ROOT as CHAT_SANDBOX_CACHE_ROOT };
