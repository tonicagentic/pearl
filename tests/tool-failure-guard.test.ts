import assert from "node:assert/strict";
import { test } from "node:test";

import {
  classifyFailureClass,
  shouldAllowSameInputRetry,
  toolInputSignature,
} from "../agent/lib/tool-failure-guard.ts";

test("toolInputSignature is deterministic across key order", () => {
  const a = toolInputSignature({ repo: "tonicagentic/pearl", branch: "main" });
  const b = toolInputSignature({ branch: "main", repo: "tonicagentic/pearl" });
  assert.equal(a, b);
});

test("classifyFailureClass handles known failure buckets", () => {
  assert.equal(
    classifyFailureClass({ message: "operation timed out", outcome: "failed" }),
    "timeout",
  );
  assert.equal(
    classifyFailureClass({ message: "could not resolve host github.com", outcome: "failed" }),
    "network",
  );
  assert.equal(
    classifyFailureClass({ message: "HTTP 403 forbidden", outcome: "failed" }),
    "auth",
  );
  assert.equal(
    classifyFailureClass({ message: "repository not found", outcome: "failed" }),
    "not_found",
  );
  assert.equal(
    classifyFailureClass({ message: "updates were rejected by repository rules", outcome: "failed" }),
    "rules",
  );
  assert.equal(
    classifyFailureClass({ outcome: "interrupted" }),
    "interrupted",
  );
});

test("shouldAllowSameInputRetry only allows idempotent network/timeout retries", () => {
  assert.equal(
    shouldAllowSameInputRetry({
      policy: {
        idempotent: true,
        retryOn: ["network", "timeout"],
        maxAttempts: 2,
        rationale: "read",
      },
      failureClass: "network",
      priorFailures: 0,
    }),
    true,
  );

  assert.equal(
    shouldAllowSameInputRetry({
      policy: {
        idempotent: true,
        retryOn: ["network", "timeout"],
        maxAttempts: 2,
        rationale: "read",
      },
      failureClass: "network",
      priorFailures: 1,
    }),
    false,
  );

  assert.equal(
    shouldAllowSameInputRetry({
      policy: {
        idempotent: false,
        retryOn: [],
        maxAttempts: 1,
        rationale: "write",
      },
      failureClass: "network",
      priorFailures: 0,
    }),
    false,
  );
});
