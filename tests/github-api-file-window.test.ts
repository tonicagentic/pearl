import assert from "node:assert/strict";
import { test } from "node:test";

import { getGithubFileContents } from "../lib/agent/github-api.ts";

test("getGithubFileContents supports snippet windows", async () => {
  const originalFetch = globalThis.fetch;
  const body = {
    path: "README.md",
    type: "file",
    encoding: "base64",
    size: 1000,
    content: Buffer.from(
      Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join("\n"),
    ).toString("base64"),
  };

  globalThis.fetch = async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  try {
    const result = await getGithubFileContents("token", {
      owner: "o",
      repo: "r",
      path: "README.md",
      startLine: 10,
      maxLines: 5,
      maxChars: 2000,
    });
    const lines = (result.content ?? "").split("\n");
    assert.equal(result.truncated, true);
    assert.equal(lines[0], "line 10");
    assert.equal(lines[9], "line 19");
    assert.equal(lines.length, 10);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("getGithubFileContents clamps maxChars by default", async () => {
  const originalFetch = globalThis.fetch;
  const long = "x".repeat(100_000);
  const body = {
    path: "LONG.md",
    type: "file",
    encoding: "base64",
    size: long.length,
    content: Buffer.from(long).toString("base64"),
  };
  globalThis.fetch = async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  try {
    const result = await getGithubFileContents("token", {
      owner: "o",
      repo: "r",
      path: "LONG.md",
    });
    assert.equal(result.truncated, true);
    assert.equal((result.content?.length ?? 0) <= 12_100, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
