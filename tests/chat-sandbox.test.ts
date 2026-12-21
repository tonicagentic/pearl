import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type {
  SandboxPrepareContext,
  SandboxSessionContext,
} from "eve/sandbox/provider";

const blobs = new Map<string, Uint8Array>();
const stub = `data:text/javascript,${encodeURIComponent(`
  const blobs = globalThis.__pearlChatSandboxBlobs;
  export async function putPrivateBlob(pathname, body) {
    blobs.set(pathname, body instanceof Uint8Array ? body : new Uint8Array(body));
    return { pathname };
  }
  export async function readPrivateBlobBytes(pathname) {
    return blobs.get(pathname) ?? null;
  }
  export async function deletePrivateBlobs(pathnames) {
    for (const pathname of pathnames) blobs.delete(pathname);
  }
`)}`;

(globalThis as { __pearlChatSandboxBlobs?: Map<string, Uint8Array> }).__pearlChatSandboxBlobs =
  blobs;

const hooks = registerHooks({
  resolve(name, context, next) {
    return name === "@/lib/blob/private"
      ? { shortCircuit: true, url: stub }
      : next(name, context);
  },
});

const previousStore = process.env.BLOB_STORE_ID;
process.env.BLOB_STORE_ID = "mock-chat-sandbox";

const {
  CHAT_SANDBOX_CACHE_ROOT,
  createChatSandboxImplementation,
} = await import("../agent/lib/chat-sandbox.ts");

after(async () => {
  hooks.deregister();
  if (previousStore === undefined) delete process.env.BLOB_STORE_ID;
  else process.env.BLOB_STORE_ID = previousStore;
  await rm(CHAT_SANDBOX_CACHE_ROOT, { force: true, recursive: true });
});

function sessionContext(sessionId: string): SandboxSessionContext {
  return {
    kind: "session",
    resolveProjectPath: (path) => join(process.cwd(), path),
    session: {
      auth: { current: null, initiator: null },
      id: sessionId,
    },
    storagePath: join(tmpdir(), "pearl-chat-sandbox-missing-cache"),
  };
}

function prepareContext(templateKey: string): SandboxPrepareContext {
  return {
    files: {
      async list() {
        return [];
      },
      async read() {
        return new Uint8Array();
      },
      async readText() {
        return "";
      },
    },
    isEmpty: false,
    log() {},
    async populate(connection) {
      await connection.writeFiles({
        files: [
          {
            content: Buffer.from("seeded"),
            path: "/workspace/seed.txt",
          },
        ],
      });
    },
    resolveProjectPath: (path) => join(process.cwd(), path),
    async resourcesDirectory() {
      return undefined;
    },
    storagePath: join(tmpdir(), "pearl-chat-sandbox-missing-cache"),
    templateKey() {
      return templateKey.padEnd(64, "0");
    },
  };
}

async function readText(
  connection: { readFile(options: { path: string }): Promise<Uint8Array | ReadableStream<Uint8Array> | null> },
  path: string,
): Promise<string | null> {
  const bytes = await connection.readFile({ path });
  if (bytes === null) return null;
  if (bytes instanceof Uint8Array) return Buffer.from(bytes).toString("utf8");
  return await new Response(bytes).text();
}

test("chat sandbox cache lives under the process temp directory", () => {
  assert.equal(CHAT_SANDBOX_CACHE_ROOT.startsWith(tmpdir()), true);
  assert.equal(CHAT_SANDBOX_CACHE_ROOT.includes("/var/task"), false);
});

test("missing templates rebuild under /tmp and stay writable", async () => {
  const provider = createChatSandboxImplementation();
  const sessionId = `rebuild-${randomUUID()}`;
  const artifact = { templateKey: `missing${randomUUID().slice(0, 16)}`, version: 1 as const };
  const started = await provider.start(sessionContext(sessionId), undefined, artifact);
  try {
    await started.connection.writeFiles({
      files: [
        {
          content: Buffer.from("photo-bytes"),
          path: "/workspace/.eve/attachments/photo.jpg",
        },
      ],
    });
    assert.equal(
      await readText(started.connection, "/workspace/.eve/attachments/photo.jpg"),
      "photo-bytes",
    );
    const home = await started.connection.spawn({
      command: "printf '%s' \"$HOME\"",
      env: {},
      workingDirectory: "/workspace",
    });
    const chunks: Buffer[] = [];
    const reader = home.stdout.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(Buffer.from(value));
    }
    assert.equal((await home.wait()).exitCode, 0);
    assert.equal(Buffer.concat(chunks).toString("utf8"), "/");
  } finally {
    await started.connection.close?.();
    await provider.onSessionEnd(sessionContext(sessionId), started.state, {
      reason: "completed",
    });
  }
});

test("prepare seeds a template that start copies into the session", async () => {
  const provider = createChatSandboxImplementation();
  const templateKey = `prep${randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const artifact = await provider.prepare(prepareContext(templateKey));
  const sessionId = `prepare-${randomUUID()}`;
  const started = await provider.start(sessionContext(sessionId), undefined, artifact);
  try {
    assert.equal(await readText(started.connection, "/workspace/seed.txt"), "seeded");
  } finally {
    await started.connection.close?.();
    await provider.onSessionEnd(sessionContext(sessionId), started.state, {
      reason: "completed",
    });
  }
});

test("close checkpoints files and resume restores them after the local directory is gone", async () => {
  const provider = createChatSandboxImplementation();
  const sessionId = `checkpoint-${randomUUID()}`;
  const artifact = { templateKey: `ckpt${randomUUID().slice(0, 16)}`, version: 1 as const };
  const started = await provider.start(sessionContext(sessionId), undefined, artifact);
  await started.connection.writeFiles({
    files: [
      {
        content: Buffer.from("kept-across-steps"),
        path: "/workspace/.eve/attachments/note.txt",
      },
    ],
  });
  await started.connection.close?.();

  const sessionRoot = join(
    CHAT_SANDBOX_CACHE_ROOT,
    "sessions",
    started.state.sessionKey,
  );
  await rm(sessionRoot, { force: true, recursive: true });

  const resumed = await provider.resume(
    sessionContext(sessionId),
    artifact,
    started.state,
  );
  try {
    assert.equal(
      await readText(resumed, "/workspace/.eve/attachments/note.txt"),
      "kept-across-steps",
    );
  } finally {
    await resumed.close?.();
    await provider.onSessionEnd(sessionContext(sessionId), started.state, {
      reason: "completed",
    });
  }
});

test("resume throws when neither the local directory nor a checkpoint exists", async () => {
  const provider = createChatSandboxImplementation();
  const sessionId = `gone-${randomUUID()}`;
  const sessionKey = (await import("node:crypto"))
    .createHash("sha256")
    .update(sessionId)
    .digest("hex")
    .slice(0, 24);
  await assert.rejects(
    provider.resume(
      sessionContext(sessionId),
      { templateKey: "unused", version: 1 },
      { sessionKey, version: 1 },
    ),
    /gone/,
  );
});
