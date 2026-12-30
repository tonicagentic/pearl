import {
  hasPaintedAnswer,
  isNewThreadSend,
} from "../components/assistant-ui/elements/thread-presentation";
import { pearlPhase } from "@/lib/chat/pearl-phase";
import {
  lastTimelineBlockIndex,
  splitAssistantBlocks,
  type AssistantMessagePart,
} from "../src/assistant-blocks";

describe("conversation entrances", () => {
  const empty = { conversationId: "c", userId: null, messageCount: 0, running: false };
  const first = {
    conversationId: "c", messageCount: 2, userId: "u1", userIndex: 0,
    running: true, preparing: false,
  };
  const followup = { ...first, userId: "u2", userIndex: 2, messageCount: 4 };

  it("does not treat a running history snapshot, switch or prepend as a send", () => {
    expect(isNewThreadSend(empty, first)).toBe(false);
    expect(isNewThreadSend({ ...empty, conversationId: null }, first)).toBe(false);
    expect(isNewThreadSend({ ...first, conversationId: "other", running: false }, followup)).toBe(false);
    expect(isNewThreadSend(first, followup)).toBe(false);
  });

  it("recognizes a local preview once, including before its running status", () => {
    const preview = { ...first, preparing: true, running: false, messageCount: 1 };
    expect(isNewThreadSend(empty, preview)).toBe(true);
    expect(isNewThreadSend(preview, first)).toBe(false);
    expect(isNewThreadSend({ ...first, conversationId: null }, first)).toBe(false);
  });

  it("recognizes a batched append and ignores every subsequent layout", () => {
    expect(isNewThreadSend({ ...first, running: false }, followup)).toBe(true);
    expect(isNewThreadSend(followup, followup)).toBe(false);
    expect(isNewThreadSend(followup, { ...followup, running: false })).toBe(false);
  });
});

describe("thinking handoff", () => {
  const text = (value: string) => ({ type: "text", text: value });
  const search = { type: "tool-call", toolName: "search" };
  function painted(parts: AssistantMessagePart[], running = true) {
    const blocks = splitAssistantBlocks(parts);
    return hasPaintedAnswer(parts, blocks, lastTimelineBlockIndex(blocks), running);
  }

  it("retains status through a partial first word, with or without a timeline", () => {
    for (const prefix of [[], [search], [text("Looking this up. "), search]]) {
      expect(painted([...prefix, text("  ")])).toBe(false);
      expect(painted([...prefix, text("Pear")])).toBe(false);
      expect(painted([...prefix, text("Pearl ")])).toBe(true);
      expect(painted([...prefix, text("Pearl")], false)).toBe(true);
    }
  });

  it("accepts visible media, but lets later work reclaim status", () => {
    expect(painted([search, { type: "image" }])).toBe(true);
    expect(painted([text("Done. "), search])).toBe(false);
  });

  it("keeps Pearl thinking through a search and nods on a short final reply only when live", () => {
    const reply = [text("Checking now. "), search, text("Yes.")];
    expect(pearlPhase("running", painted(reply), true)).toBe("thinking");
    expect(pearlPhase("complete", painted(reply, false), true)).toBe("answering");
    expect(pearlPhase("complete", painted(reply, false), false)).toBe("idle");
  });

  it("does not change Pearl's phase on each subsequent delta", () => {
    const phases = ["H", "Hi", "Hi ", "Hi t", "Hi there"].map((value) =>
      pearlPhase("running", painted([text(value)]), true),
    );
    expect(phases).toEqual(["thinking", "thinking", "answering", "answering", "answering"]);
  });
});
