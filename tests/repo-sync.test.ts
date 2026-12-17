import assert from "node:assert/strict";
import { test } from "node:test";

import { parseSyncOutput } from "../lib/coder/workspace-git.ts";

const sha = "a".repeat(40);

test("parseSyncOutput reads a clean merge", () => {
  assert.deepEqual(parseSyncOutput(`PEARL_SYNC clean ${sha}\n`), {
    status: "ok",
    sha,
  });
});

test("parseSyncOutput lists unmerged paths and does not treat them as a commit", () => {
  assert.deepEqual(
    parseSyncOutput("PEARL_SYNC conflict\nmobile/components/chat/chat-screen.tsx\n"),
    {
      status: "conflict",
      paths: ["mobile/components/chat/chat-screen.tsx"],
    },
  );
});

test("parseSyncOutput reports a dirty checkout and a diverged branch", () => {
  assert.deepEqual(parseSyncOutput("PEARL_SYNC dirty\n"), { status: "dirty" });
  assert.deepEqual(parseSyncOutput("PEARL_SYNC diverged\n"), { status: "diverged" });
});

test("parseSyncOutput rejects a conflict with no paths and a bad sha", () => {
  assert.equal(parseSyncOutput("PEARL_SYNC conflict\n").status, "error");
  assert.equal(parseSyncOutput("PEARL_SYNC clean abc\n").status, "error");
  assert.equal(parseSyncOutput("").status, "error");
});
