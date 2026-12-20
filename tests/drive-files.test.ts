import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, describe, it } from "node:test";

import {
  buildDriveListQuery,
  readDriveFileContent,
} from "../lib/agent/drive-api.ts";
import {
  driveCanvasPath,
  driveFileProxyUrl,
  drivePreviewKind,
  parseDriveCanvasPath,
  parseDriveFileIdFromUrl,
} from "../lib/drive/file-ref.ts";
import {
  DRIVE_PDF_READ_MAX_BYTES,
  DRIVE_PROXY_MAX_BYTES,
  driveFileExceedsCap,
  driveProxyHeaders,
  sanitizeDriveRangeHeader,
} from "../lib/drive/proxy.ts";
import { driveFilesFromToolResult } from "../lib/drive/tool-result.ts";
import {
  isDrivePreviewTool,
  isTimelineCoveredPart,
  splitAssistantBlocks,
} from "../mobile/src/assistant-blocks.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("Drive file refs", () => {
  it("parses Drive file and open URLs", () => {
    assert.equal(
      parseDriveFileIdFromUrl(
        "https://drive.google.com/file/d/1AbCDefGhijkLMNOP/view?usp=sharing",
      ),
      "1AbCDefGhijkLMNOP",
    );
    assert.equal(
      parseDriveFileIdFromUrl(
        "https://drive.google.com/open?id=1AbCDefGhijkLMNOP",
      ),
      "1AbCDefGhijkLMNOP",
    );
    assert.equal(
      parseDriveFileIdFromUrl(
        "https://docs.google.com/document/d/1AbCDefGhijkLMNOP/edit",
      ),
      "1AbCDefGhijkLMNOP",
    );
    assert.equal(
      parseDriveFileIdFromUrl(
        "https://drive.google.com/drive/folders/1AbCDefGhijkLMNOP",
      ),
      null,
    );
    assert.equal(parseDriveFileIdFromUrl("https://example.com/file"), null);
  });

  it("builds proxy and canvas paths", () => {
    assert.equal(
      driveFileProxyUrl("1AbCDefGhijkLMNOP"),
      "/api/drive/files/1AbCDefGhijkLMNOP",
    );
    assert.equal(
      driveFileProxyUrl("1AbCDefGhijkLMNOP", { meta: true }),
      "/api/drive/files/1AbCDefGhijkLMNOP?meta=1",
    );
    const path = driveCanvasPath({
      id: "1AbCDefGhijkLMNOP",
      name: "Pointing Fingers (v5).m4a",
    });
    assert.equal(path, "drive/1AbCDefGhijkLMNOP/Pointing Fingers (v5).m4a");
    assert.deepEqual(parseDriveCanvasPath(path), {
      fileId: "1AbCDefGhijkLMNOP",
      name: "Pointing Fingers (v5).m4a",
    });
  });

  it("classifies preview kinds from mime and name", () => {
    assert.equal(
      drivePreviewKind({ name: "demo.m4a", mimeType: "audio/mp4" }),
      "audio",
    );
    assert.equal(
      drivePreviewKind({ name: "notes.md", mimeType: "text/markdown" }),
      "markdown",
    );
    assert.equal(
      drivePreviewKind({ name: "brief.pdf", mimeType: "application/pdf" }),
      "pdf",
    );
  });
});

describe("Drive proxy helpers", () => {
  it("accepts byte ranges and rejects junk", () => {
    assert.equal(sanitizeDriveRangeHeader("bytes=0-1023"), "bytes=0-1023");
    assert.equal(sanitizeDriveRangeHeader("bytes=100-"), "bytes=100-");
    assert.equal(sanitizeDriveRangeHeader("items=0-1"), null);
  });

  it("caps oversized files and sets inline headers", () => {
    assert.equal(driveFileExceedsCap(String(DRIVE_PROXY_MAX_BYTES + 1), DRIVE_PROXY_MAX_BYTES), true);
    assert.equal(driveFileExceedsCap("1024", DRIVE_PROXY_MAX_BYTES), false);
    const headers = driveProxyHeaders({
      name: "demo.m4a",
      mimeType: "audio/mp4",
      download: false,
    });
    assert.equal(headers.get("content-type"), "audio/mp4");
    assert.match(headers.get("content-disposition") ?? "", /^inline;/);
    assert.equal(headers.get("cache-control"), "private, no-store");
  });
});

describe("Drive tool result cards", () => {
  it("reads files from list and read results", () => {
    assert.deepEqual(
      driveFilesFromToolResult({
        status: "ok",
        files: [{ id: "1AbCDefGhijkLMNOP", name: "demo.m4a", mimeType: "audio/mp4" }],
      }),
      [{ id: "1AbCDefGhijkLMNOP", name: "demo.m4a", mimeType: "audio/mp4" }],
    );
    assert.deepEqual(
      driveFilesFromToolResult({
        status: "ok",
        file: { id: "1AbCDefGhijkLMNOP", name: "notes.md" },
      }),
      [{ id: "1AbCDefGhijkLMNOP", name: "notes.md" }],
    );
    assert.deepEqual(driveFilesFromToolResult({ status: "error" }), []);
  });
});

describe("Drive folder listing query", () => {
  it("lists children of a folder and still applies a name search", () => {
    assert.equal(buildDriveListQuery(), "trashed = false");
    assert.equal(
      buildDriveListQuery({ folderId: "1AbCDefGhijkLMNOP" }),
      "trashed = false and '1AbCDefGhijkLMNOP' in parents",
    );
    assert.equal(
      buildDriveListQuery({
        folderId: "1AbCDefGhijkLMNOP",
        query: "demo",
      }),
      "trashed = false and '1AbCDefGhijkLMNOP' in parents and (name contains 'demo' or fullText contains 'demo')",
    );
    assert.throws(
      () => buildDriveListQuery({ folderId: "../not-a-folder" }),
      /Invalid Drive folder id/,
    );
  });
});

describe("Drive PDF extract path", () => {
  it("extracts bounded PDF text for the agent", async () => {
    const pdf = await readFile("evals/attachments/fixtures/long-digest.pdf");
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("alt=media")) {
        return new Response(pdf, {
          status: 200,
          headers: { "content-type": "application/pdf" },
        });
      }
      return Response.json({
        id: "1AbCDefGhijkLMNOP",
        name: "digest.pdf",
        mimeType: "application/pdf",
        size: String(pdf.byteLength),
        webViewLink: "https://drive.google.com/file/d/1AbCDefGhijkLMNOP/view",
      });
    }) as typeof fetch;

    const result = await readDriveFileContent("token", "1AbCDefGhijkLMNOP");
    assert.equal(result.file.name, "digest.pdf");
    assert.ok(result.content);
    assert.match(
      (result.content ?? "").replace(/\s+/g, " "),
      /Internal engineering digest/,
    );
    assert.equal(result.truncated, true);
    assert.match(result.contentNote ?? "", /Extracted PDF text/);
  });

  it("returns metadata only when a PDF is over the read cap", async () => {
    globalThis.fetch = (async () =>
      Response.json({
        id: "1AbCDefGhijkLMNOP",
        name: "huge.pdf",
        mimeType: "application/pdf",
        size: String(DRIVE_PDF_READ_MAX_BYTES + 1),
      })) as typeof fetch;

    const result = await readDriveFileContent("token", "1AbCDefGhijkLMNOP");
    assert.equal(result.content, null);
    assert.match(result.contentNote ?? "", /larger than/);
  });
});

describe("Drive chat cards", () => {
  it("keeps Drive tools on the timeline and also in the message body", () => {
    assert.equal(isDrivePreviewTool("list_drive_files"), true);
    assert.equal(
      isTimelineCoveredPart({
        type: "tool-call",
        toolName: "list_drive_files",
        status: { type: "complete" },
      }),
      false,
    );
    const blocks = splitAssistantBlocks([
      {
        type: "tool-call",
        toolName: "list_drive_files",
        status: { type: "complete" },
      },
      { type: "text", text: "Here are the demos." },
    ]);
    assert.deepEqual(
      blocks.map((block) => block.kind),
      ["timeline", "content", "content"],
    );
    assert.deepEqual(blocks[0]?.indices, [0]);
    assert.deepEqual(blocks[1]?.indices, [0]);
    assert.deepEqual(blocks[2]?.indices, [1]);
  });

  it("turns Drive markdown links into cards and plays audio from the proxy", async () => {
    const markdown = await readFile(
      "components/assistant-ui/elements/markdown-text.tsx",
      "utf8",
    );
    const mobileMarkdown = await readFile(
      "mobile/components/assistant-ui/elements/markdown-text.tsx",
      "utf8",
    );
    const card = await readFile(
      "components/assistant-ui/elements/drive-file-card.tsx",
      "utf8",
    );
    const mobileCard = await readFile(
      "mobile/components/assistant-ui/elements/drive-file-card.tsx",
      "utf8",
    );
    assert.match(markdown, /parseDriveFileIdFromUrl\(href\)/);
    assert.match(markdown, /<DriveFileCard/);
    assert.match(mobileMarkdown, /parseDriveFileIdFromUrl\(href\)/);
    assert.match(mobileMarkdown, /<DriveFileCard/);
    assert.match(card, /<audio[\s\S]*src=\{proxyUrl\}/);
    assert.match(card, /driveFileProxyUrl\(file\.id\)/);
    assert.match(mobileCard, /DriveAudioPlayer/);
    assert.match(mobileCard, /downloadDriveFileToCache/);
  });
});
