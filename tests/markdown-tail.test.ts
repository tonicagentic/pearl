import assert from "node:assert/strict";
import { test } from "node:test";
import {
  splitClosedAndOpen,
  stabilizeStreamingMarkdown,
} from "../lib/markdown-tail.ts";

test("splitClosedAndOpen keeps an unclosed fence in the open tail", () => {
  const src = "Intro\n\n```js\nconst x = 1";
  const { closed, open } = splitClosedAndOpen(src);
  assert.equal(closed, "Intro\n\n");
  assert.equal(open, "```js\nconst x = 1");
});

test("splitClosedAndOpen splits on the last blank line", () => {
  const src = "Para one.\n\nPara two.\n\nOpen tail";
  const { closed, open } = splitClosedAndOpen(src);
  assert.equal(closed, "Para one.\n\nPara two.\n\n");
  assert.equal(open, "Open tail");
});

test("splitClosedAndOpen returns whole string as open when no break", () => {
  const src = "Hello world";
  const { closed, open } = splitClosedAndOpen(src);
  assert.equal(closed, "");
  assert.equal(open, "Hello world");
});

test("live lists, soft wraps and tables stay in the same block through settle", () => {
  for (const src of ["- one\n- two", "soft\nwrap", "| a |\n| --- |\n| b |"]) {
    assert.deepEqual(splitClosedAndOpen(src), { closed: "", open: src });
  }
  const code = "```ts\nconst a = 1;\n\nconst b = 2;\n```\n";
  assert.deepEqual(splitClosedAndOpen(code + "Next"), { closed: code, open: "Next" });
});

test("stabilizeStreamingMarkdown closes dangling bold and code", () => {
  assert.equal(stabilizeStreamingMarkdown("**hi"), "**hi**");
  assert.equal(stabilizeStreamingMarkdown("`code"), "`code`");
  assert.ok(stabilizeStreamingMarkdown("```\ncode").endsWith("```"));
});
