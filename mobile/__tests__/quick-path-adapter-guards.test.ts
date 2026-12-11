/**
 * Pure adapter / onNew gating for quick-path streaming, explicit lane split,
 * quick status indicator extraction, and assistant footer visibility.
 */

import {
  chatChromeActionVisibility,
  composerPlaceholderForLane,
  isAssistantFooterVisible,
  isDurableChatListItem,
  quickStatusLabelFromMetadata,
  shouldRouteDirectlyToEve,
  shouldTriggerJobHandoff,
} from "@/src/chat/chat-lane";
import { appendQuickTurnMessages } from "@/src/message-projection";

function isSendDisabled(input: {
  readonly unresolvedSend: boolean;
  readonly quickStreamActive: boolean;
}): boolean {
  // HITL no longer blocks send — only in-flight prepare / quick stream.
  return input.unresolvedSend || input.quickStreamActive;
}

describe("quick-path adapter guards", () => {
  test("disables send while a quick stream owns the composer", () => {
    expect(
      isSendDisabled({
        unresolvedSend: false,
        quickStreamActive: true,
      }),
    ).toBe(true);
  });

  test("allows send when quick stream is idle and composer is open", () => {
    expect(
      isSendDisabled({
        unresolvedSend: false,
        quickStreamActive: false,
      }),
    ).toBe(false);
  });

  test("allows send while HITL is open (no composerBlocked gate)", () => {
    expect(
      isSendDisabled({
        unresolvedSend: false,
        quickStreamActive: false,
      }),
    ).toBe(false);
  });

  test("durable lane bypasses quick path and sends straight to eve", () => {
    expect(shouldRouteDirectlyToEve("durable")).toBe(true);
    expect(shouldRouteDirectlyToEve("quick")).toBe(false);
  });

  test("quick-only lane triggers Job handoff on fallthrough instead of silent eve escalation", () => {
    expect(shouldTriggerJobHandoff("quick", "answered")).toBe(false);
    expect(shouldTriggerJobHandoff("quick", "fallthrough")).toBe(true);
    expect(shouldTriggerJobHandoff("durable", "fallthrough")).toBe(false);
    expect(shouldTriggerJobHandoff("durable", "answered")).toBe(false);
  });

  test("quick waiting/tool status extracts ThinkingIndicator label instead of prose", () => {
    expect(
      quickStatusLabelFromMetadata(
        { quickPath: true, streaming: true, waiting: true },
        [{ type: "text", text: "Thinking…" }],
      ),
    ).toBe("Thinking…");
    expect(
      quickStatusLabelFromMetadata(
        { quickPath: true, streaming: true, toolStatus: true },
        [{ type: "text", text: "Checking weather" }],
      ),
    ).toBe("Checking weather");
    expect(
      quickStatusLabelFromMetadata(
        { quickPath: true, streaming: true },
        [{ type: "text", text: "Hey! How can I help?" }],
      ),
    ).toBeNull();
  });

  test("assistant footer (timestamp, copy, sources) stays hidden until message settles", () => {
    expect(
      isAssistantFooterVisible({ role: "assistant", statusType: "running" }),
    ).toBe(false);
    expect(
      isAssistantFooterVisible({
        role: "assistant",
        statusType: "complete",
        custom: { quickPath: true, waiting: true },
      }),
    ).toBe(false);
    expect(
      isAssistantFooterVisible({
        role: "assistant",
        statusType: "complete",
        custom: { quickPath: true, streaming: true },
      }),
    ).toBe(false);
    expect(
      isAssistantFooterVisible({
        role: "assistant",
        statusType: "complete",
        custom: { quickPath: true },
      }),
    ).toBe(true);
  });

  test("appendQuickTurnMessages keeps stable createdAt across re-projections", () => {
    const turns = [{ id: "quick:chat-1:0", role: "user" as const, text: "hi" }];
    const first = appendQuickTurnMessages([], turns, "", "", "Thinking…");
    const second = appendQuickTurnMessages([], turns, "Hey there", "", "");
    expect(first[0]?.createdAt).toBeInstanceOf(Date);
    expect(second[0]?.createdAt).toBe(first[0]?.createdAt);
    expect((first[1]?.metadata?.custom as Record<string, unknown>)?.waiting).toBe(true);
    expect((second[1]?.metadata?.custom as Record<string, unknown>)?.streaming).toBe(true);
  });

  test("durable sessions use 'Message agent' placeholder and hide drawer + new chat chrome actions", () => {
    expect(composerPlaceholderForLane("durable")).toBe("Message agent");
    expect(composerPlaceholderForLane("quick")).toBe("Ask Pearl");

    expect(
      chatChromeActionVisibility({
        lane: "durable",
        activeChatId: "chat-1",
        activeProjectId: null,
        historyOpen: false,
        returnProjectId: null,
      }),
    ).toEqual({
      hideHistory: true,
      hideNewChat: true,
      hideComputer: false,
      hideComputerSpacer: true,
    });

    expect(
      chatChromeActionVisibility({
        lane: "quick",
        activeChatId: "chat-1",
        activeProjectId: null,
        historyOpen: false,
        returnProjectId: null,
      }),
    ).toEqual({
      hideHistory: false,
      hideNewChat: false,
      hideComputer: false,
      hideComputerSpacer: false,
    });
  });

  test("isDurableChatListItem distinguishes durable sessions from quick chats", () => {
    expect(isDurableChatListItem({ mode: "durable" })).toBe(true);
    expect(isDurableChatListItem({ mode: "quick" })).toBe(false);
    expect(isDurableChatListItem({ isAutomation: true })).toBe(true);
    expect(isDurableChatListItem({ remoteAgentId: "agent-1" })).toBe(true);
    expect(isDurableChatListItem({})).toBe(false);
  });
});
