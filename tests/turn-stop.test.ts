import assert from "node:assert/strict";
import { test } from "node:test";

import {
  cancelledTurnWithoutReply,
  isFollowUpQuestion,
  shortCircuitCancellationFollowUp,
} from "../lib/chat/turn-stop.ts";

test("cancelledTurnWithoutReply detects a cancelled turn with no assistant output", () => {
  const events = [
    { type: "turn.settled", data: { turnId: "t1", outcome: "cancelled" } },
    { type: "delivery.settled", data: {} },
  ];
  const messages = [
    { role: "user", parts: [{ type: "text" }], metadata: { turnId: "t1" } },
  ];
  assert.equal(cancelledTurnWithoutReply(events, messages), true);
});

test("isFollowUpQuestion matches the shared status follow-up phrasing", () => {
  assert.equal(isFollowUpQuestion("what happened?"), true);
  assert.equal(isFollowUpQuestion("  Why did you stop  "), true);
  assert.equal(isFollowUpQuestion("continue with taxes"), false);
});

test("shortCircuitCancellationFollowUp returns local explanation for what-happened prompts", () => {
  const events = [
    { type: "turn.started", data: { turnId: "t1" } },
    { type: "turn.settled", data: { turnId: "t1", outcome: "cancelled", error: { message: "Turn cancelled by user after another message arrived." } } },
  ];
  const messages = [
    { role: "user", parts: [{ type: "text" }], metadata: { turnId: "t1" } },
  ];
  assert.equal(
    shortCircuitCancellationFollowUp({
      text: "what happened?",
      events,
      messages,
    }),
    "Previous response stopped because you sent another message.",
  );
  assert.equal(
    shortCircuitCancellationFollowUp({
      text: "continue with taxes",
      events,
      messages,
    }),
    null,
  );
});
