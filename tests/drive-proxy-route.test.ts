import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, describe, it } from "node:test";

const FILE_ID = "1AbCDefGhijkLMNOP";

const stub = `data:text/javascript,${encodeURIComponent(`
  export const state = {
    viewer: { id: "viewer" },
    token: { ok: true, token: "drive-token" },
    file: {
      id: "${FILE_ID}",
      name: "demo.m4a",
      mimeType: "audio/mp4",
      size: "2048",
      modifiedTime: null,
      webViewLink: "https://drive.google.com/file/d/${FILE_ID}/view",
      owner: null,
    },
    lastRange: null,
  };
  export const getSetupStatus = async () => ({ appReady: true });
  export const getServerViewer = async () => state.viewer;
  export const resolveDriveToken = async () => state.token;
  export const getDriveFileMetadata = async () => state.file;
  export const exportDriveFileText = async () => "exported text";
  export const openDriveFileMedia = async (_token, _file, options) => {
    state.lastRange = options?.range ?? null;
    const headers = new Headers({
      "content-type": "audio/mp4",
      "content-length": "4",
      "accept-ranges": "bytes",
    });
    if (options?.range) {
      headers.set("content-range", "bytes 0-3/2048");
      return new Response("demo", { status: 206, headers });
    }
    return new Response("demo", { status: 200, headers });
  };
`)}`;

const mocked = new Set([
  "@/lib/setup",
  "@/lib/session",
  "@/lib/agent/drive-api",
]);

const hooks = registerHooks({
  resolve(name, context, next) {
    if (mocked.has(name)) return { shortCircuit: true, url: stub };
    return next(name === "next/server" ? "next/server.js" : name, context);
  },
});
after(() => hooks.deregister());

const stateModule = await import(stub);
const { GET } = await import("../app/api/drive/files/[fileId]/route.ts");

function request(path: string, headers?: HeadersInit) {
  return GET(new Request(`https://pearl.test${path}`, { headers }), {
    params: Promise.resolve({ fileId: FILE_ID }),
  });
}

describe("Drive file proxy route", () => {
  it("rejects unsigned viewers", async () => {
    stateModule.state.viewer = null;
    const response = await request(`/api/drive/files/${FILE_ID}`);
    assert.equal(response.status, 401);
    stateModule.state.viewer = { id: "viewer" };
  });

  it("rejects oversized files before streaming bytes", async () => {
    stateModule.state.file = {
      ...stateModule.state.file,
      size: String(50 * 1024 * 1024 + 1),
    };
    const response = await request(`/api/drive/files/${FILE_ID}`);
    assert.equal(response.status, 413);
    stateModule.state.file = { ...stateModule.state.file, size: "2048" };
  });

  it("forwards a valid Range header and keeps the Google token off the client", async () => {
    const response = await request(`/api/drive/files/${FILE_ID}`, {
      range: "bytes=0-3",
    });
    assert.equal(response.status, 206);
    assert.equal(stateModule.state.lastRange, "bytes=0-3");
    assert.equal(response.headers.get("content-range"), "bytes 0-3/2048");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.match(response.headers.get("content-disposition") ?? "", /^inline;/);
    const body = await response.text();
    assert.equal(body.includes("drive-token"), false);
  });

  it("ignores a junk Range header", async () => {
    const response = await request(`/api/drive/files/${FILE_ID}`, {
      range: "items=0-1",
    });
    assert.equal(response.status, 200);
    assert.equal(stateModule.state.lastRange, null);
  });
});
