import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { isEditableCanvasPath, mimeTypeForPath } from "../lib/design/file-preview.ts";
import {
  isEditableFileName, isNativeDocument, MAX_ARTIFACT_BYTES, MAX_EDITABLE_CHARS,
  MAX_INLINE_ARTIFACT_BYTES, uploadProblem, validArtifactName,
} from "../lib/library/artifact-upload.ts";
import { matchesArtifactType, readUpload, stagingPath, uploadPath } from "../lib/library/artifact-upload-server.ts";

test("only known text and source types are editable, with matching canvas and upload rules", () => {
  for (const name of ["README", "index.tsx", "app.mjs", "text.txt", "a.csv", "test.yaml", "x.md", "app.py", "x.mmd", "x.jsonl"]) {
    assert.equal(validArtifactName(name), true, name);
    assert.equal(isEditableFileName(name), true, name);
    assert.equal(isEditableCanvasPath(name), true, name);
  }
  for (const name of ["a.html", "a.svg", "a.scene.json", "a.bin", "a.zip", "app", "a.exe", "file.png", "invoice.pdf", "a.doc", "a.docx"]) {
    assert.equal(isEditableFileName(name), false, name);
    assert.equal(isEditableCanvasPath(name), false, name);
  }
  for (const name of ["a.html", "a.svg", "a.docm", "../a.txt", "a\\b.txt", "x%2f.txt", "a\n.txt", "a\u202etxt.exe", "x".repeat(180) + ".ts"]) {
    assert.equal(validArtifactName(name), false, name);
  }
  assert.equal(MAX_EDITABLE_CHARS, 202_000);
  assert.equal(MAX_INLINE_ARTIFACT_BYTES, 3 * 1024 * 1024);
  assert.equal(MAX_ARTIFACT_BYTES, 25 * 1024 * 1024);
  assert.ok(uploadProblem("a.pdf", 0));
  assert.ok(uploadProblem("a.pdf", MAX_ARTIFACT_BYTES + 1));
  assert.equal(uploadProblem("a.pdf", MAX_ARTIFACT_BYTES), undefined);
});

test("native Office MIME types and signatures distinguish formats from disguised text and archives", async () => {
  for (const [ext, main, mime] of [
    ["docx", "word/document.xml", "wordprocessingml.document"],
    ["xlsx", "xl/workbook.xml", "spreadsheetml.sheet"],
    ["pptx", "ppt/presentation.xml", "presentationml.presentation"],
  ]) {
    const name = `report.${ext.toUpperCase()}`;
    assert.ok(validArtifactName(name) && isNativeDocument(name));
    assert.equal(mimeTypeForPath(name), `application/vnd.openxmlformats-officedocument.${mime}`);
    const zip = new JSZip().file("[Content_Types].xml", "<Types/>").file(main, "<document/>");
    const bytes = await zip.generateAsync({ type: "nodebuffer" });
    assert.equal(await matchesArtifactType(name, bytes), true);
    assert.equal(await matchesArtifactType(ext === "docx" ? "a.xlsx" : "a.docx", bytes), false);
    assert.equal(await matchesArtifactType(name, Buffer.from("PK\x03\x04")), false);
  }
  for (const [ext, stream, mime] of [
    ["doc", "WordDocument", "msword"], ["xls", "Workbook", "vnd.ms-excel"], ["ppt", "PowerPoint Document", "vnd.ms-powerpoint"],
  ]) {
    const name = `original.${ext}`;
    assert.ok(validArtifactName(name) && isNativeDocument(name));
    assert.equal(mimeTypeForPath(name), `application/${mime}`);
    const bytes = Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.from(stream + "\0", "utf16le")]);
    assert.equal(await matchesArtifactType(name, bytes), true);
    assert.equal(await matchesArtifactType("file.txt", bytes), false);
  }
  assert.equal(await matchesArtifactType("text.md", Buffer.from([0xff])), false);
  assert.equal(await matchesArtifactType("text.md", Buffer.from("a\0b")), false);
  assert.equal(await matchesArtifactType("text.md", Buffer.from("hello 👋")), true);
  assert.equal(await matchesArtifactType("bad.pdf", Buffer.from("<html>")), false);
  assert.equal(await matchesArtifactType("good.pdf", Buffer.from("%PDF-1.7")), true);
});

test("IDs stay stable while staging keys bind account, name, size and attempt outside the library", async () => {
  const id = "7b9fdd19-176c-4a68-84f3-3a39cb16684b";
  const prefix = `artifacts/${"a".repeat(64)}/`;
  assert.equal(uploadPath(prefix, "bad", "a.txt"), null);
  assert.equal(uploadPath(prefix, id, "../b.txt"), null);
  const pathname = uploadPath(prefix, id, "a.txt")!;
  assert.equal(pathname, `${prefix}uploads/${id}/a.txt`);
  const key = stagingPath(prefix, pathname, 12, id);
  assert.equal(key.startsWith(prefix), false);
  assert.notEqual(key, stagingPath("other/", pathname, 12, id));
  assert.notEqual(key, stagingPath(prefix, pathname + "x", 12, id));
  assert.notEqual(key, stagingPath(prefix, pathname, 13, id));
  assert.notEqual(key, stagingPath(prefix, pathname, 12, "next"));
  const stream = new ReadableStream({ start(controller) {
    controller.enqueue(Buffer.alloc(3));
    controller.enqueue(Buffer.alloc(3));
  } });
  assert.equal(await readUpload(stream, 5), null);
});
