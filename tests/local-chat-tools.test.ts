import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { getLocalWeather } from "../lib/agent/weather-api.ts";
import { readQuickPathStream } from "../lib/chat/quick-path-stream.ts";

describe("getLocalWeather", () => {
  it("rejects an empty city without throwing", async () => {
    const result = await getLocalWeather("   ");
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.error, /city/i);
    }
  });
});

describe("readQuickPathStream tool status", () => {
  it("forwards tool-start and tool-end labels", async () => {
    const body = [
      JSON.stringify({
        type: "tool-start",
        toolName: "get_weather",
        label: "Checking the weather",
      }),
      JSON.stringify({
        type: "tool-end",
        toolName: "get_weather",
        label: "Checking the weather",
      }),
      JSON.stringify({ type: "text-delta", delta: "Sunny" }),
      JSON.stringify({
        type: "done",
        chatId: "chat-1",
        turns: [
          { id: "quick:chat-1:0", role: "user", text: "weather?" },
          { id: "quick:chat-1:1", role: "assistant", text: "Sunny" },
        ],
      }),
      "",
    ].join("\n");

    const labels: Array<string | null> = [];
    const deltas: string[] = [];
    const result = await readQuickPathStream(
      new Response(body, {
        status: 200,
        headers: { "content-type": "application/x-ndjson" },
      }),
      {
        onToolStatus: (label) => labels.push(label),
        onTextDelta: (delta) => deltas.push(delta),
      },
    );

    assert.equal(result.outcome, "answered");
    assert.deepEqual(labels, ["Checking the weather", null]);
    assert.deepEqual(deltas, ["Sunny"]);
  });
});
