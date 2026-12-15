import assert from "node:assert/strict";
import { test } from "node:test";

import userBrief from "../agent/instructions/user-brief.ts";
import { briefTopics, indexLines } from "../agent/instructions/lib/brief.ts";
import {
  passesQuietMood,
  passesQuietSitWithClose,
  passesReflection,
} from "../evals/introspection/quiet-voice.ts";

test("plain questions and reflection don't request workspace indexes", () => {
  for (const text of [
    "What is the capital of Portugal?",
    "I just got off a long call with my parents and feel drained.",
    "Why do I do that?",
    "What did we decide?",
  ]) {
    assert.ok(!Object.values(briefTopics(text)).some(Boolean), text);
  }
  assert.ok(briefTopics("Where do I live?").profile);
  assert.ok(briefTopics("Check my wiki").wiki);
  assert.ok(briefTopics("What can I sell?").capabilities);
  assert.ok(briefTopics("What am I working toward?").goals);
  assert.ok(briefTopics("Any open loops?").issues);
});

test("brief reads are keyed by topic, principal and turn, not tool-loop length", async () => {
  const keys: unknown[] = [];
  const dynamic = (userBrief as unknown as Record<symbol, (ctx: unknown) =>
    Promise<{ content: string } | null>>)[Symbol.for("eve.dynamic")];
  const messages = [{ role: "user", content: "2 + 2" }];
  const principal = { principalId: "alex", principalType: "user" };
  const ctx = {
    session: { auth: { current: principal } },
    turn: { id: "turn-a" },
    messages: async () => messages,
    memo: async (key: unknown[]) => {
      keys.push(key);
      return [`Loaded ${key[0]}`];
    },
  };
  assert.equal(await dynamic(ctx), null);
  assert.deepEqual(keys, []);
  messages.push({ role: "user", content: "List my goals" });
  assert.match((await dynamic(ctx))!.content, /Loaded goals/);
  messages.push({ role: "tool", content: "one result" });
  await dynamic(ctx);
  messages.push({ role: "user", content: "Actually my open issues" });
  await dynamic(ctx);
  ctx.turn.id = "turn-b";
  await dynamic(ctx);
  principal.principalId = "sam";
  await dynamic(ctx);
  assert.deepEqual(keys, [
    ["goals", "alex", "turn-a"],
    ["goals", "alex", "turn-a"],
    ["issues", "alex", "turn-a"],
    ["issues", "alex", "turn-b"],
    ["issues", "sam", "turn-b"],
  ]);
});

test("optional indexes bound rows and characters without splitting entries", () => {
  assert.deepEqual(indexLines(["one", "two"], 2, "more"), ["one", "two"]);
  assert.deepEqual(indexLines(["one", "two"], 1, "more"), ["one", "… more"]);
  assert.deepEqual(indexLines(["one", "https://example.com"], 5, "more", 12), ["one", "… more"]);
});

test("a mood may end naturally; a reflection may develop beyond three sentences", () => {
  const mood = "That sounds draining, especially after such a long call.";
  assert.ok(passesQuietMood(mood));
  assert.ok(passesQuietMood(`${mood} What stayed with you?`));
  assert.ok(!passesQuietMood(`${mood} What happened? And then?`));
  assert.ok(!passesQuietSitWithClose(`${mood} What stayed with you?`));
  const reflection = "You felt sure before they asked. Then you had to defend it. " +
    "That might be the tiring part. Even a settled choice keeps going back on trial.";
  assert.ok(passesReflection(reflection));
  assert.ok(passesReflection('Being asked can settle “Am I wanted?” without restoring that ease.'));
  assert.ok(!passesReflection("I want to understand. Is it hard?"));
  assert.ok(!passesQuietMood(reflection));
  assert.ok(!passesReflection(""));
});
