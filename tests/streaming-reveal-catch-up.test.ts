import assert from "node:assert/strict";
import { test } from "node:test";
import {
  __resetStreamingRevealForTests,
  advanceStreamingReveal,
  snapStreamingReveal,
  tokenize,
} from "../lib/streaming-text-reveal.ts";
import { stabilizeStreamingMarkdown } from "../lib/markdown-tail.ts";

test("snapStreamingReveal shows the buffered catch-up text immediately with no fade", () => {
  __resetStreamingRevealForTests();
  snapStreamingReveal();
  const tokens = tokenize("one two three four five six");
  const progress = advanceStreamingReveal(tokens, 20, 1_000);
  assert.equal(progress.shown, 6);
  assert.equal(progress.fadeFromWord, 6);
});

test("after snap, the next single word shows immediately with tip fade", () => {
  __resetStreamingRevealForTests();
  snapStreamingReveal();
  const backlog = tokenize("one two three four five six");
  const first = advanceStreamingReveal(backlog, 20, 1_000);
  assert.equal(first.shown, 6);
  assert.equal(first.fadeFromWord, 6);

  const grown = tokenize("one two three four five six seven");
  const next = advanceStreamingReveal(grown, 20, 1_010);
  assert.equal(next.shown, 7, "full buffer is visible immediately");
  assert.equal(next.fadeFromWord, 6, "tip fade starts at previous frontier");
});

test("burst of many words in one advance shows all with no tip fade", () => {
  __resetStreamingRevealForTests();
  const words = Array.from({ length: 120 }, (_, i) => `w${i}`).join(" ");
  const tokens = tokenize(words);
  const progress = advanceStreamingReveal(tokens, 20, 1_000);
  assert.equal(progress.shown, 120);
  assert.equal(progress.fadeFromWord, 120);
});

test("keyed reveal progress keeps concurrent parts isolated", () => {
  __resetStreamingRevealForTests();
  const tokensA = tokenize("one two three");
  const tokensB = tokenize("alpha beta gamma delta");
  snapStreamingReveal("msgA:p1");
  const a = advanceStreamingReveal(tokensA, 20, 1_000, "msgA:p1");
  assert.equal(a.shown, 3);

  snapStreamingReveal("msgB:p1");
  const b = advanceStreamingReveal(tokensB, 20, 1_000, "msgB:p1");
  assert.equal(b.shown, 4);

  // Resetting A must not wipe B's snapped progress.
  snapStreamingReveal("msgA:p1");
  const bAgain = advanceStreamingReveal(tokensB, 20, 1_050, "msgB:p1");
  assert.equal(bAgain.shown, 4);
  assert.equal(bAgain.fadeFromWord, 4);
});

test("advanceStreamingReveal is idempotent across StrictMode double-renders", () => {
  __resetStreamingRevealForTests();
  const tokens = tokenize("hello world");
  const first = advanceStreamingReveal(tokens, 20, 1_000, "strict:1");
  const second = advanceStreamingReveal(tokens, 20, 1_001, "strict:1");
  assert.equal(first.fadeFromWord, 0);
  assert.equal(second.fadeFromWord, 0);
});

test("stabilizeStreamingMarkdown ignores backticks inside closed code fences", () => {
  const src = "```js\nconst s = `template\n```\nAfter fence";
  assert.equal(stabilizeStreamingMarkdown(src), src);
});
