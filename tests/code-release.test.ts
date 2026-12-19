import assert from "node:assert/strict";
import { test } from "node:test";

import { classifyGitFailure } from "../lib/coder/git-errors.ts";
import { mergeBlocker, summarizeChecks } from "../lib/coder/github-checks.ts";
import { inspectRepoFiles } from "../lib/coder/repo-inspection.ts";
import { releaseClaimDecision } from "../lib/coder/release-store.ts";
import { updateWorkflow, validateOtaRelease } from "../lib/coder/eas-release.ts";
import { cancellationNotice } from "../lib/chat/turn-stop.ts";

const sha = "a".repeat(40);

test("git failures name the stage without returning command output", () => {
  assert.match(classifyGitFailure("clone", "remote: HTTP 403").message, /denied/);
  assert.match(classifyGitFailure("clone", "repository not found").message, /could not find/);
  assert.match(classifyGitFailure("push", "protected branch hook declined").message, /repository rules/);
  assert.equal(
    classifyGitFailure("clone", "bearer secret-value").message,
    "Git clone failed. Check access, branch history, and repository rules.",
  );
});

test("repo inspection follows the Pearl CI shape", () => {
  const inspected = inspectRepoFiles({
    rootPackage: JSON.stringify({ scripts: { typecheck: "tsc", test: "node --test" } }),
    mobilePackage: JSON.stringify({ scripts: { test: "jest" } }),
    appJson: JSON.stringify({ expo: { version: "0.1.12", runtimeVersion: { policy: "appVersion" } } }),
    easJson: JSON.stringify({ build: { preview: { channel: "preview", env: { EXPO_PUBLIC_AGENT_URL: "https://pearl.diy" } } } }),
    workflow: "node-version: 26\npnpm typecheck\nnpm test\n",
    instructions: ["AGENTS.md"],
  });
  assert.equal(inspected.nodeVersion, "26");
  assert.deepEqual(inspected.packageManagers, ["pnpm", "npm"]);
  assert.equal(inspected.expo?.version, "0.1.12");
  assert.deepEqual(inspected.expo?.publicEnv, ["EXPO_PUBLIC_AGENT_URL"]);
  assert.ok(inspected.checks.includes("pnpm typecheck"));
});

test("merge waits for the approved commit, a clean PR, and completed checks", () => {
  const green = summarizeChecks({
    sha, draft: false, mergeable: "clean", status: "success",
    runs: [{ name: "unit", status: "completed", conclusion: "success" }],
  });
  assert.equal(mergeBlocker(green, sha), null);
  assert.match(mergeBlocker(green, "b".repeat(40)) ?? "", /head changed/);
  assert.match(mergeBlocker({ ...green, draft: true }, sha) ?? "", /draft/);
  assert.match(mergeBlocker({ ...green, mergeable: "dirty" }, sha) ?? "", /repo_sync/);
  const failed = summarizeChecks({
    sha, status: "failure",
    runs: [{ name: "unit", status: "completed", conclusion: "failure", output: { title: "token secret leaked" } }],
  });
  assert.equal(failed.state, "failure");
  assert.match(failed.failures[0]?.summary ?? "", /redacted/);
  assert.equal(summarizeChecks({ sha }).state, "unknown");
});

test("an update stops when the runtime or channel does not match", () => {
  const ready = {
    sourceSha: sha, approvedSha: sha, appVersion: "0.1.12", runtimePolicy: "appVersion",
    installedRuntime: "0.1.12", channel: "preview", profileChannel: "preview", publicEnv: ["EXPO_PUBLIC_AGENT_URL"],
  };
  assert.equal(validateOtaRelease(ready).ok, true);
  assert.equal(validateOtaRelease({ ...ready, installedRuntime: "0.1.11" }).ok, false);
  assert.equal(validateOtaRelease({ ...ready, installedRuntime: null }).ok, false);
  assert.equal(validateOtaRelease({ ...ready, profileChannel: "production" }).ok, false);
  assert.equal(updateWorkflow("preview").fileName, "publish-preview.yml");
  assert.match(updateWorkflow("production").yaml, /channel: production/);
});

test("a release is not published twice while its result is unknown", () => {
  assert.equal(releaseClaimDecision(null), "start");
  assert.equal(releaseClaimDecision("needs_workflow"), "start");
  assert.equal(releaseClaimDecision("failed", true), "start");
  assert.equal(releaseClaimDecision("failed"), "blocked");
  assert.equal(releaseClaimDecision("unknown"), "blocked");
  assert.equal(releaseClaimDecision("published"), "reuse");
  assert.equal(releaseClaimDecision("running"), "reuse");
});

test("a cancelled turn can be retried only when it published nothing", () => {
  const events = [
    { type: "turn.started" },
    { type: "turn.settled", data: { outcome: "cancelled" } },
  ];
  assert.equal(cancellationNotice(events)?.retry, true);
  assert.equal(cancellationNotice([
    { type: "turn.started" },
    { type: "call.started" },
    { type: "turn.settled", data: { outcome: "cancelled", error: { message: "bearer secret" } } },
  ])?.retry, false);
  assert.equal(cancellationNotice([
    { type: "turn.started" },
    { type: "turn.settled", data: { outcome: "cancelled", error: { message: "You’ve reached your usage spend cap." } } },
  ])?.retry, false);
  assert.deepEqual(cancellationNotice([
    { type: "turn.started" },
    {
      type: "turn.settled",
      data: { outcome: "cancelled", error: { message: "Turn cancelled by user after another message arrived." } },
    },
  ]), {
    text: "Previous response stopped because you sent another message.",
    retry: false,
  });
});
