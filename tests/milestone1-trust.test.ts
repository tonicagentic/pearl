import assert from "node:assert/strict";
import test from "node:test";

import {
  extractChatAuditEvents,
  mergeActivityItems,
} from "../lib/activity/log.ts";
import { buildExportArchiveEntries } from "../lib/account/export-account.ts";
import {
  EPHEMERAL_MARKER,
  MODE_MARKER,
} from "../lib/agent-mode-context.ts";
import { readTurnClientIntent } from "../agent/lib/turn-context.ts";

test("extractChatAuditEvents captures approvals, denials, and audited tool calls", () => {
  const t1 = new Date("2026-12-10T10:00:00.000Z");
  const t2 = new Date("2026-12-10T10:01:00.000Z");
  const t3 = new Date("2026-12-10T10:02:00.000Z");
  const t4 = new Date("2026-12-10T10:03:00.000Z");

  const items = extractChatAuditEvents([
    {
      id: "e1",
      chatId: "c1",
      chatTitle: "Email thread",
      event: { type: "approval.requested", prompt: "Send email to Alex?" },
      createdAt: t1,
    },
    {
      id: "e2",
      chatId: "c1",
      chatTitle: "Email thread",
      event: { type: "approval.resolved", decision: "denied" },
      createdAt: t2,
    },
    {
      id: "e3",
      chatId: "c1",
      chatTitle: "Email thread",
      event: {
        type: "tool.started",
        toolCallId: "tc-1",
        toolName: "mail__send_gmail_message",
      },
      createdAt: t3,
    },
    {
      id: "e4",
      chatId: "c1",
      chatTitle: "Email thread",
      event: {
        type: "tool.completed",
        toolCallId: "tc-1",
        toolName: "mail__send_gmail_message",
      },
      createdAt: t4,
    },
  ]);

  const merged = mergeActivityItems(items, 10);
  assert.equal(merged.length, 3);
  // Newest first; tool call tc-1 collapsed from started -> completed (ok).
  assert.equal(merged[0]?.title, "Sent Gmail message");
  assert.equal(merged[0]?.status, "ok");
  assert.equal(merged[1]?.title, "Action denied");
  assert.equal(merged[1]?.status, "denied");
  assert.equal(merged[2]?.title, "Approval requested");
  assert.equal(merged[2]?.status, "pending");
});

test("buildExportArchiveEntries builds complete archive with unique note filenames", () => {
  const entries = buildExportArchiveEntries({
    exportedAt: "2026-12-11T00:00:00.000Z",
    viewer: { id: "u1", name: "Alex", email: "alex@example.com" },
    profile: { displayName: "Alex" },
    memoryMarkdown: "# Memory\n- Prefers concise answers.\n",
    areas: [{ id: "a1", name: "Health" }],
    issues: [{ id: "i1", title: "Renew passport" }],
    taskLists: [],
    projects: [{ id: "p1", name: "Pearl" }],
    goals: [{ id: "g1", title: "Ship v1" }],
    updates: [],
    links: [],
    notes: [
      {
        id: "note-aaaa1111",
        title: "Launch Plan",
        markdown: "First draft",
        projectId: "p1",
        updatedAt: "2026-12-11T00:00:00.000Z",
      },
      {
        id: "note-bbbb2222",
        title: "Launch Plan",
        markdown: "Second draft",
        projectId: "p1",
        updatedAt: "2026-12-11T00:00:00.000Z",
      },
    ],
    quotes: [],
    wikiFiles: [{ path: "ops/deploy.md", markdown: "# Deploy\nSteps..." }],
    chats: [{ id: "c1", title: "Morning check-in" }],
    customAgents: [],
    automations: [],
    capabilities: [],
    conceptSchemas: [],
    skills: [],
    activity: [],
  });

  const paths = new Set(entries.map((entry) => entry.path));
  assert.ok(paths.has("README.md"));
  assert.ok(paths.has("account/profile.json"));
  assert.ok(paths.has("account/memory.md"));
  assert.ok(paths.has("projects/notes/launch-plan.md"));
  assert.ok(paths.has("projects/notes/launch-plan-note-bbb.md"));
  assert.ok(paths.has("wiki/ops/deploy.md"));
  assert.ok(paths.has("activity/recent-activity.json"));
});

test("readTurnClientIntent parses eveEphemeral marker cleanly", () => {
  const normal = readTurnClientIntent([
    {
      role: "user",
      kind: "context.instruction",
      content: `Client context: {"${MODE_MARKER}":"agent"}`,
    },
  ]);
  assert.equal(normal.ephemeral, false);

  const temp = readTurnClientIntent([
    {
      role: "user",
      kind: "context.instruction",
      content: `Client context: {"${MODE_MARKER}":"agent","${EPHEMERAL_MARKER}":"true"}`,
    },
  ]);
  assert.equal(temp.ephemeral, true);
});
