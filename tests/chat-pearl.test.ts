import assert from "node:assert/strict";
import test from "node:test";
import { isPearlChat, pearlPhase } from "../lib/chat/pearl-phase.ts";

test("new and existing Pearl chats exclude both kinds of external identity", () => {
  assert.equal(isPearlChat(undefined, null), true);
  assert.equal(isPearlChat(null, null), true);
  assert.equal(isPearlChat({ id: "custom" }, null), false);
  assert.equal(isPearlChat(undefined, "remote"), false);
  assert.equal(isPearlChat({ id: "custom" }, "remote"), false);
});

test("only a locally submitted, painted reply transitions from thinking to answering", () => {
  assert.equal(pearlPhase("running", false, true), "thinking");
  assert.equal(pearlPhase("running", true, true), "answering");
  assert.equal(pearlPhase("complete", true, true), "answering");
  assert.equal(pearlPhase("complete", false, true), "idle");
  for (const status of ["incomplete", "requires-action", undefined]) {
    assert.equal(pearlPhase(status, true, true), "idle");
  }
});

test("hydrating a running or settled turn never arms a nod", () => {
  assert.equal(pearlPhase("running", false, false), "thinking");
  assert.equal(pearlPhase("running", true, false), "idle");
  assert.equal(pearlPhase("complete", true, false), "idle");
});
