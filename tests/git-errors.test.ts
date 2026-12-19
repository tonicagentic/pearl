import assert from "node:assert/strict";
import { test } from "node:test";

import { classifyGitFailure, GitFailure } from "../lib/coder/git-errors.ts";

test("classifyGitFailure detects sandbox-template outages", () => {
  const detail = classifyGitFailure(
    "clone",
    "SandboxTemplateNotProvisionedError: Sandbox template \"/path\" is not available to this runtime",
  );
  assert.equal(detail.code, "sandbox_template_missing");
});

test("classifyGitFailure keeps generic fallback wording for unknown clone errors", () => {
  const detail = classifyGitFailure("clone", "something weird happened");
  assert.equal(detail.code, "unknown");
  assert.match(detail.message, /^Git clone failed\./);
});

test("GitFailure stores structured code", () => {
  const failure = new GitFailure({
    code: "network",
    message: "network issue",
  });
  assert.equal(failure.code, "network");
  assert.equal(failure.message, "network issue");
});
