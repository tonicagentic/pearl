import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

describe("LOCAL_CHAT_TOOL_LABELS", () => {
  it("covers the expanded read tools", async () => {
    const source = await readFile("lib/chat/local-chat-tools.ts", "utf8");
    assert.match(source, /list_issues:\s*"Checking your tasks"/);
    assert.match(source, /list_project_files:\s*"Listing project files"/);
    assert.match(source, /read_project_file:\s*"Reading a project file"/);
    assert.match(source, /list_automations:\s*"Listing your automations"/);
    assert.match(source, /list_capabilities:\s*"Listing your capabilities"/);
    assert.match(source, /list_issues:\s*tool\(/);
    assert.match(source, /list_project_files:\s*tool\(/);
    assert.match(source, /read_project_file:\s*tool\(/);
    assert.match(source, /list_automations:\s*tool\(/);
    assert.match(source, /list_capabilities:\s*tool\(/);
    assert.match(source, /chatProjectId/);
  });
});

describe("update_project approval", () => {
  it("declares an once() approval gate", async () => {
    const source = await readFile("agent/tools/update_project.ts", "utf8");
    assert.match(source, /approval:\s*\{/);
    assert.match(source, /once\(\)/);
  });
});
