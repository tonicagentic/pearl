import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const wikiPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../lib/db/wiki.ts",
);

test("saveWikiPage uses one atomic SQL statement (neon-http)", () => {
  const source = readFileSync(wikiPath, "utf8");
  const start = source.indexOf("export async function saveWikiPage");
  assert.ok(start >= 0, "saveWikiPage should be defined");
  const nextExport = source.indexOf("\nexport ", start + 1);
  const body = source.slice(start, nextExport === -1 ? undefined : nextExport);

  assert.equal(
    body.includes(".transaction("),
    false,
    "neon-http cannot run interactive transactions",
  );
  assert.match(body, /WITH current_page AS/);
  assert.match(body, /rev_insert AS/);
  assert.match(body, /rev_update AS/);
  assert.match(body, /should_coalesce/);
  assert.match(body, /expectedVersion/);
});

test("wiki queries always filter by userId", () => {
  const source = readFileSync(wikiPath, "utf8");
  for (const name of [
    "listWikiPages",
    "getWikiPage",
    "saveWikiPage",
    "softDeleteWikiPage",
    "moveWikiPage",
    "listWikiRevisions",
    "searchWiki",
  ]) {
    const start = source.indexOf(`export async function ${name}`);
    assert.ok(start >= 0, `${name} should be defined`);
    const nextExport = source.indexOf("\nexport ", start + 1);
    const body = source.slice(
      start,
      nextExport === -1 ? undefined : nextExport,
    );
    assert.match(
      body,
      /userId/,
      `${name} must scope reads/writes to the signed-in user`,
    );
  }
});

test("write and delete wiki tools require approval", () => {
  const write = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../agent/tools/write_wiki_page.ts"),
    "utf8",
  );
  const del = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../agent/tools/delete_wiki_page.ts"),
    "utf8",
  );
  assert.match(write, /approval:\s*always\(\)/);
  assert.match(del, /approval:\s*always\(\)/);
});
