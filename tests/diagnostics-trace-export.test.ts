import assert from "node:assert/strict";
import { test } from "node:test";

import {
  projectTurnTrace,
  type IndexedStreamEvent,
} from "../lib/diagnostics/trace-export.ts";

test("projectTurnTrace builds canonical usage and tool rows", () => {
  const events: IndexedStreamEvent[] = [
    {
      eventIndex: 10,
      event: {
        type: "usage.recorded",
        scope: { turnId: "turn-1" },
        data: { usage: { costUsd: 0.15, inputTokens: 1200, outputTokens: 80 } },
      },
    },
    {
      eventIndex: 11,
      event: {
        type: "call.settled",
        scope: { turnId: "turn-1" },
        data: { name: "web_search", outcome: "completed" },
      },
    },
    {
      eventIndex: 12,
      event: {
        type: "turn.settled",
        scope: { turnId: "turn-1" },
        data: { outcome: "completed" },
        meta: { at: "2026-01-01T00:00:01.000Z" },
      },
    },
  ];
  const trace = projectTurnTrace({
    userId: "user-1",
    chatId: "chat-1",
    turnId: "turn-1",
    events,
    includeConversationContent: false,
  });

  assert.equal(trace.turnOutcome, "completed");
  assert.equal(trace.model.inputTokens, 1200);
  assert.equal(trace.model.outputTokens, 80);
  assert.equal(trace.model.costUsd, 0.15);
  assert.equal(trace.tools.length, 1);
  assert.equal(trace.tools[0]?.name, "web_search");
});
