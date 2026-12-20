import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  contentTypeForWorkspacePath,
  designFileExtension,
  isDesignFilePath,
} from "../agent/lib/design-files.ts";
import {
  chatFileUrl,
  dispositionFilename,
  isMermaidWorkspacePath,
  isSvgWorkspacePath,
  pathsMatchWorkspaceFile,
  sanitizeWorkspaceLookupPath,
} from "../lib/design/chat-file-url.ts";
import {
  fileBasename,
  mimeTypeForPath,
  prefersInAppPreview,
  previewKindLabel,
} from "../lib/design/file-preview.ts";
import { previewKindForPath } from "../lib/design/preview-kind.ts";
import { wrapMermaidAsSvgFixture } from "../lib/design/render.ts";
import { parseDesignScene } from "../lib/design/scene.ts";
import {
  extractSvgDocument,
  prepareSvgDocument,
  sanitizeSvgDocument,
  svgToDataUrl,
  workspaceSvgPath,
} from "../lib/design/svg.ts";

describe("design file helpers", () => {
  it("detects design extensions and skips prose content types", () => {
    assert.equal(isDesignFilePath("/workspace/poster.html"), true);
    assert.equal(isDesignFilePath("/workspace/mark.svg"), true);
    assert.equal(isDesignFilePath("/workspace/flow.mmd"), true);
    assert.equal(isDesignFilePath("/workspace/room.scene.json"), true);
    assert.equal(isDesignFilePath("/workspace/essay.md"), false);
    assert.equal(designFileExtension("/workspace/room.scene.json"), ".scene.json");
    assert.equal(
      contentTypeForWorkspacePath("/workspace/poster.html"),
      "text/html; charset=utf-8",
    );
    assert.equal(
      contentTypeForWorkspacePath("/workspace/mark.svg"),
      "image/svg+xml",
    );
    assert.equal(
      contentTypeForWorkspacePath("/workspace/essay.md"),
      "text/markdown",
    );
  });

  it("maps paths to canvas preview kinds", () => {
    assert.equal(previewKindForPath("/workspace/a.md"), "markdown");
    assert.equal(previewKindForPath("/workspace/a.html"), "html");
    assert.equal(previewKindForPath("/workspace/a.svg"), "svg");
    assert.equal(previewKindForPath("/workspace/a.mmd"), "mermaid");
    assert.equal(previewKindForPath("/workspace/a.scene.json"), "scene");
    assert.equal(previewKindForPath("/workspace/a.pdf"), "pdf");
    assert.equal(previewKindForPath("/workspace/a.png"), "image");
    assert.equal(previewKindForPath("/workspace/a.m4a"), "audio");
    assert.equal(previewKindForPath("/workspace/a.mp3"), "audio");
    assert.equal(previewKindForPath("/workspace/a.txt"), "text");
  });

  it("labels kinds and picks native vs in-app preview", () => {
    assert.equal(fileBasename("/workspace/docs/a.md"), "a.md");
    assert.equal(previewKindLabel("image"), "Image");
    assert.equal(mimeTypeForPath("/workspace/a.png"), "image/png");
    assert.equal(mimeTypeForPath("/workspace/a.pdf"), "application/pdf");
    assert.equal(mimeTypeForPath("/workspace/a.m4a"), "audio/mp4");
    assert.equal(previewKindLabel("audio"), "Audio");
    assert.equal(prefersInAppPreview("/workspace/a.m4a"), true);
    assert.equal(prefersInAppPreview("/workspace/a.md"), true);
    assert.equal(prefersInAppPreview("/workspace/a.html"), true);
    assert.equal(prefersInAppPreview("/workspace/a.png"), false);
    assert.equal(prefersInAppPreview("/workspace/a.svg"), false);
  });

  it("wraps Mermaid source as an SVG fixture for offline tests", () => {
    const svg = wrapMermaidAsSvgFixture("flowchart LR\n  a-->b");
    assert.match(svg, /^<svg /);
    assert.match(svg, /flowchart LR/);
  });
});

describe("svg extract and sanitize", () => {
  it("extracts the first SVG document from model prose", () => {
    const text =
      "Here you go:\n```svg\n<svg viewBox=\"0 0 24 24\"><circle cx=\"12\" cy=\"12\" r=\"8\"/></svg>\n```\nDone.";
    const extracted = extractSvgDocument(text);
    assert.equal(
      extracted,
      '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>',
    );
  });

  it("returns null when no SVG document is present", () => {
    assert.equal(extractSvgDocument("no graphics here"), null);
    assert.equal(prepareSvgDocument("still nothing"), null);
  });

  it("strips script, foreignObject, handlers, and javascript URLs", () => {
    const dirty =
      '<svg viewBox="0 0 10 10">' +
      '<script>alert(1)</script>' +
      '<foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>' +
      '<a href="javascript:alert(1)" onclick="evil()"><circle cx="5" cy="5" r="2"/></a>' +
      "</svg>";
    const clean = sanitizeSvgDocument(dirty);
    assert.equal(/<script/i.test(clean), false);
    assert.equal(/foreignObject/i.test(clean), false);
    assert.equal(/onclick/i.test(clean), false);
    assert.equal(/javascript:/i.test(clean), false);
    assert.match(clean, /<circle/);
  });

  it("prepareSvgDocument extracts then sanitizes", () => {
    const prepared = prepareSvgDocument(
      'prefix <svg><script>x</script><rect width="1" height="1"/></svg> suffix',
    );
    assert.ok(prepared);
    assert.equal(/script/i.test(prepared!), false);
    assert.match(prepared!, /<rect/);
  });

  it("normalizes workspace SVG paths", () => {
    assert.equal(workspaceSvgPath("mark"), "/workspace/mark.svg");
    assert.equal(workspaceSvgPath("/workspace/logo.svg"), "/workspace/logo.svg");
    assert.equal(workspaceSvgPath("workspace/icon"), "/workspace/icon.svg");
  });

  it("builds data URLs for SVG documents", () => {
    const dataUrl = svgToDataUrl('<svg viewBox="0 0 1 1"/>');
    assert.match(dataUrl, /^data:image\/svg\+xml;charset=utf-8,/);
    assert.match(dataUrl, /viewBox/);
  });
});

describe("chat file URLs", () => {
  it("rejects unsafe lookup paths", () => {
    assert.equal(sanitizeWorkspaceLookupPath("../etc/passwd"), null);
    assert.equal(sanitizeWorkspaceLookupPath("/workspace/mark.svg"), "/workspace/mark.svg");
  });

  it("builds download and inline URLs", () => {
    assert.equal(
      chatFileUrl({ chatId: "c1", path: "/workspace/a.svg" }),
      "/api/chats/c1/files?path=%2Fworkspace%2Fa.svg",
    );
    assert.equal(
      chatFileUrl({ chatId: "c1", path: "/workspace/a.svg", download: true }),
      "/api/chats/c1/files?path=%2Fworkspace%2Fa.svg&download=1",
    );
  });

  it("matches stored paths and detects SVGs and Mermaid", () => {
    assert.equal(isSvgWorkspacePath("/workspace/mark.svg"), true);
    assert.equal(isSvgWorkspacePath("/workspace/note.md"), false);
    assert.equal(isMermaidWorkspacePath("/workspace/flow.mmd"), true);
    assert.equal(isMermaidWorkspacePath("/workspace/note.md"), false);
    assert.equal(
      pathsMatchWorkspaceFile("/workspace/mark.svg", "/workspace/mark.svg"),
      true,
    );
    assert.equal(
      pathsMatchWorkspaceFile("/workspace/mark.svg", "mark.svg"),
      true,
    );
    assert.equal(dispositionFilename('/workspace/say "hi".svg'), "say _hi_.svg");
  });
});

describe("parseDesignScene", () => {
  const valid = {
    version: 1,
    background: "#0f1115",
    camera: { position: [3, 2, 5], target: [0, 0, 0], fov: 45 },
    lights: [
      { type: "ambient", color: "#ffffff", intensity: 0.4 },
      {
        type: "directional",
        color: "#ffffff",
        intensity: 1,
        position: [4, 6, 2],
      },
    ],
    meshes: [
      {
        id: "hero",
        type: "box",
        position: [0, 0.5, 0],
        color: "#c4a574",
      },
    ],
  };

  it("accepts a valid scene", () => {
    const result = parseDesignScene(JSON.stringify(valid));
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.scene.meshes[0]?.type, "box");
    }
  });

  it("rejects unknown mesh types", () => {
    const bad = {
      ...valid,
      meshes: [{ id: "x", type: "torus" }],
    };
    const result = parseDesignScene(JSON.stringify(bad));
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.error, /Unknown mesh type/);
    }
  });

  it("rejects non-https gltfUrl", () => {
    const bad = { ...valid, gltfUrl: "javascript:alert(1)" };
    const result = parseDesignScene(JSON.stringify(bad));
    assert.equal(result.ok, false);
  });
});
