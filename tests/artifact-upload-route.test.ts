import assert from "node:assert/strict";
import { mock, test } from "node:test";

test("private upload requires auth, checks metadata and bytes before create-only publication, and cleans staging", {
  skip: typeof mock.module !== "function",
}, async (t) => {
  let user: string | null = null;
  const size = 3 * 1024 * 1024 + 1;
  const id = "7b9fdd19-176c-4a68-84f3-3a39cb16684b";
  let stage = "";
  let contentType = "application/pdf";
  const bytes = Buffer.alloc(size);
  let published = "";
  const removed: string[] = [];
  t.mock.module("../lib/session.ts", { exports: { getServerViewer: async () => user && { id: user } } });
  t.mock.module("../lib/setup.ts", { exports: { getSetupStatus: async () => ({ appReady: true, storageMode: "database" }) } });
  t.mock.module("../lib/blob/private.ts", { exports: { deletePrivateBlobs: async (paths: string[]) => removed.push(...paths) } });
  t.mock.module("../lib/library/artifact-catalog.ts", { exports: {
    ArtifactConflict: class extends Error {},
    writeArtifact: async (input: { userId: string; pathname: string; body: Buffer; createOnly: boolean }) => {
      assert.equal(input.userId, "alice");
      assert.equal(input.createOnly, true);
      assert.ok(input.body.equals(bytes));
      published = input.pathname;
      return { etag: "v1" };
    },
  } });
  t.mock.module("@vercel/blob", { exports: {
    list: async () => ({ blobs: [] }),
    issueSignedToken: async (options: Record<string, unknown>) => {
      stage = String(options.pathname);
      assert.ok(stage.startsWith("artifacts/staging/"));
      assert.equal(options.maximumSizeInBytes, size);
      assert.deepEqual(options.allowedContentTypes, ["application/pdf"]);
      assert.deepEqual(options.operations, ["put", "delete"]);
      return { clientSigningToken: "not-for-clients" };
    },
    presignUrl: async (_: unknown, options: Record<string, unknown>) => {
      assert.equal(options.pathname, stage);
      assert.equal(options.access, "private");
      return { presignedUrl: `https://test.invalid/${options.operation}` };
    },
    get: async (pathname: string) => pathname !== stage ? null : ({
      statusCode: 200, stream: new Response(bytes).body,
      blob: { pathname, size, contentType, uploadedAt: new Date() },
    }),
  } });
  const { POST } = await import("../app/api/artifacts/upload/route.ts");
  const request = (overrides = {}) => POST(new Request("https://test.invalid/api/artifacts/upload", {
    method: "POST", body: JSON.stringify({ action: "prepare", id, name: "a.pdf", size, ...overrides }),
  }));
  assert.equal((await request()).status, 401);
  user = "alice";
  for (const invalid of [{ size: 1 }, { size: 26 * 1024 * 1024 }, { name: "../file.pdf" }, { id: "bad" }]) {
    assert.equal((await request(invalid)).status, 400);
  }
  const ticket = await (await request()).json();
  assert.equal(ticket.putUrl, "https://test.invalid/put");
  assert.equal(ticket.cancelUrl, "https://test.invalid/delete");
  assert.ok(!JSON.stringify(ticket).includes("not-for-clients"));
  const complete = { action: "complete", attempt: ticket.attempt };
  user = "bob";
  assert.equal((await request(complete)).status, 404);
  assert.ok(!removed.includes(stage));
  user = "alice";
  assert.equal((await request({ ...complete, size: size + 1 })).status, 404);
  contentType = "text/plain";
  assert.equal((await request(complete)).status, 422);
  contentType = "application/pdf";
  assert.equal((await request(complete)).status, 415);
  assert.equal(published, "");
  bytes.write("%PDF-1.7");
  assert.equal((await request(complete)).status, 200);
  assert.ok(published.endsWith(`/uploads/${id}/a.pdf`));
  assert.equal(removed.filter((path) => path === stage).length, 3);
});
