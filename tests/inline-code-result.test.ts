import assert from "node:assert/strict";
import { test } from "node:test";

import { inlineCodeResult, inlineCodeToolName } from "../lib/chat/inline-code-result.ts";
import { splitAssistantBlocks } from "../mobile/src/assistant-blocks.ts";

test("only Code result tools split the timeline, including connection-prefixed calls", () => {
  const names = [
    "report_handoff",
    "deploy_vercel",
    "publish_dev_server",
    "pin_expo_preview",
    "create_deployment",
    "build_run",
    "publish_eas_update",
  ];
  for (const name of names) {
    assert.equal(inlineCodeToolName(name), name);
    assert.equal(inlineCodeToolName(`code__provider__${name}`), name);
  }
  const parts = [
    "bash",
    "vercel__list_deployments",
    "vercel__create_deployment",
    "expo__build_run",
    "expo__build_submit",
    "deployment_logs",
    "report_handoff",
  ].map((toolName) => ({ type: "tool-call", toolName }));
  assert.deepEqual(splitAssistantBlocks(parts), [
    { kind: "timeline", indices: [0, 1] },
    { kind: "content", indices: [2, 3] },
    { kind: "timeline", indices: [4, 5] },
    { kind: "content", indices: [6] },
  ]);
});

test("direct handoffs use settled tool output, not arguments or unrelated summaries", () => {
  const handoff = {
    summary: "Updated header",
    files: [{ path: "header.ts", additions: 3, deletions: 1 }],
    preview: { url: "https://preview.example.com" },
  };
  const part = {
    toolName: "code__report_handoff",
    args: { summary: "Draft" },
    result: JSON.stringify({ status: "ok", handoff }),
  };
  assert.deepEqual(inlineCodeResult(part), { kind: "receipt", handoff });
  assert.equal(inlineCodeResult({ ...part, result: undefined }), null);
  assert.equal(inlineCodeResult({ ...part, status: { type: "running" } }), null);
  assert.equal(inlineCodeResult({ ...part, toolName: "coder" }), null);
  assert.equal(inlineCodeResult({ ...part, result: "{partial" }), null);
  assert.equal(inlineCodeResult({ ...part, result: { status: "error", handoff } }), null);
});

test("dev server and simulator previews are receipts, not deployment polls", () => {
  const url = "https://preview.example.com";
  for (const toolName of ["publish_dev_server", "pin_expo_preview"]) {
    const key = toolName === "publish_dev_server" ? "url" : "previewUrl";
    const result = { status: "ok", [key]: url, label: "Preview" };
    assert.deepEqual(inlineCodeResult({ toolName, result }), {
      kind: "receipt",
      handoff: { summary: "Preview", preview: { url } },
    });
    assert.equal(inlineCodeResult({ toolName, result: { [key]: "invalid" } }), null);
  }
});

test("preliminary Vercel output and MCP deployment/build results retain watch inputs", () => {
  const live = inlineCodeResult({
    toolName: "deploy_vercel",
    status: { type: "running" },
    result: { status: "ok", url: "https://example.vercel.app", state: "building" },
  });
  assert.equal(live?.kind, "watch");
  assert.equal(live.handle.deploymentId, "example.vercel.app");
  assert.equal(live.handle.state, "building");

  const deploy = inlineCodeResult({
    toolName: "vercel__create_deployment",
    args: { environment: "production" },
    result: { content: [{ type: "text", text: '{"id":"dpl_42","readyState":"READY"}' }] },
  });
  assert.equal(deploy?.kind, "watch");
  assert.equal(deploy.handle.deploymentId, "dpl_42");
  assert.equal(deploy.handle.target, "production");
  assert.equal(deploy.handle.state, "ready");

  const buildId = "11111111-1111-1111-1111-111111111111";
  const build = inlineCodeResult({
    toolName: "expo__build_run",
    args: { platform: "ios", buildProfile: "preview" },
    result: { content: [{ type: "text", text: `Build ID: ${buildId}` }] },
  });
  assert.equal(build?.kind, "watch");
  assert.equal(build.handle.buildId, buildId);
  assert.equal(build.handle.title, "EAS iOS preview");

  const update = inlineCodeResult({
    toolName: "publish_eas_update",
    args: { channel: "preview" },
    result: { status: "published", channel: "preview", url: "https://expo.dev/accounts/example/projects/pearl/updates/group" },
  });
  assert.equal(update?.kind, "watch");
  assert.equal(update.handle.title, "preview update");
  assert.equal(update.handle.state, "ready");
  assert.equal(update.handle.provider, "eas");
});

test("approval controls and failed calls never get replaced by stale deploy cards", () => {
  const part = { toolName: "deploy_vercel", result: { deploymentId: "dpl_42" } };
  for (const type of ["requires-action", "incomplete"]) {
    assert.equal(inlineCodeResult({ ...part, status: { type } }), null);
  }
  assert.equal(inlineCodeResult({ ...part, isError: true }), null);
  assert.equal(inlineCodeResult({ ...part, approval: {} }), null);
  assert.equal(inlineCodeResult({ ...part, approval: { approved: false } }), null);
  assert.equal(inlineCodeResult({ ...part, approval: { approved: true } })?.kind, "watch");
});
