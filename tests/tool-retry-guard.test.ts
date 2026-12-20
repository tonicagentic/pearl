import assert from "node:assert/strict";
import { test } from "node:test";

import { shouldSuppressRepeatedMcpRead } from "../agent/hooks/tool-retry-guard.ts";

test("suppresses repeated list/log/query-help MCP reads", () => {
  assert.equal(shouldSuppressRepeatedMcpRead("vercel__list_projects"), true);
  assert.equal(shouldSuppressRepeatedMcpRead("vercel__get_runtime_logs"), true);
  assert.equal(shouldSuppressRepeatedMcpRead("betterstack__source_fields"), true);
  assert.equal(shouldSuppressRepeatedMcpRead("betterstack__query_help"), true);
});

test("does not suppress non-MCP tools or unrelated MCP calls", () => {
  assert.equal(shouldSuppressRepeatedMcpRead("list_projects"), false);
  assert.equal(shouldSuppressRepeatedMcpRead("eve__search"), false);
  assert.equal(shouldSuppressRepeatedMcpRead("vercel__get_project"), false);
});
