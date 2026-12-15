import { act, render } from "@testing-library/react-native";
import React from "react";

import { AssistantMessage } from "@/components/assistant-ui/elements/thread.aui";
import { SubagentRunsProvider } from "@/components/assistant-ui/elements/task-card.aui";
import { EveEventsProvider } from "@/src/chat/eve-events";
import { ConversationProvider, type ChatConversation } from "@/src/conversation-context";
import { STALE_REVIEW_S } from "@/src/subagent-runs";

// Exercise the actual message → PartByIndex → fallback → provider/lane/card tree.
// Only the assistant-ui store/primitive and unrelated thread chrome are stubs.
jest.mock("@assistant-ui/react-native", () => ({
  useAuiState: (select: (state: unknown) => unknown) => select({ message: mockMessage }),
  MessagePrimitive: {
    Root: jest.requireActual("react-native").View,
    PartByIndex: ({ index, components }: {
      index: number;
      components: { tools: { Fallback: React.ComponentType } };
    }) => {
      const part = mockMessage.parts[index];
      if (part?.type !== "tool-call") return null;
      return <components.tools.Fallback {...part} />;
    },
  },
}));
jest.mock("@/src/chat-context", () => ({ useActiveChat: () => mockChat }));
jest.mock(require.resolve("eve/events", { paths: [`${__dirname}/../../lib`] }), () => ({
  runs: () => [],
}));
jest.mock("uniwind", () => ({ withUniwind: (c: unknown) => c, useCSSVariable: () => "#111" }));
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("@/components/assistant-ui/elements/surfaces", () => ({
  useMotion: () => true,
  stepEnter: "enter",
  ShimmerLabel: jest.requireActual("react-native").Text,
}));
jest.mock("react-native-reanimated", () => {
  const React = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  function AnimatedView(props: { entering?: unknown }) {
    const initial = React.useRef(props.entering);
    React.useEffect(() => { mockMounts.push(initial.current); }, []);
    return React.createElement(View, props);
  }
  return { __esModule: true, default: { View: AnimatedView } };
});
jest.mock("@/components/assistant-ui/elements/session-timeline", () => jest.requireActual("@/src/assistant-blocks"));
jest.mock("@/components/assistant-ui/elements/quote-selection", () => ({
  QuoteSelectionProvider: jest.requireActual("react").Fragment,
}));
jest.mock("@/components/assistant-ui/elements/todo-list", () => ({ SessionTodoList: () => null }));
jest.mock("@/components/assistant-ui/elements/file-tool-claim", () => ({ MessageFileToolClaims: () => null }));
jest.mock("@/components/assistant-ui/elements/assistant-thinking", () => ({ AssistantThinking: () => null }));
jest.mock("@/components/assistant-ui/elements/connection-cards", () => ({ ConnectionCards: () => null }));
jest.mock("@/components/assistant-ui/elements/tool-fallback", () => ({}));
jest.mock("@/components/assistant-ui/elements/thread-composer.aui", () => ({}));
jest.mock("@/components/assistant-ui/elements/attachment.aui", () => ({}));
jest.mock("@/components/assistant-ui/elements/composer-morph", () => ({}));
jest.mock("@/components/assistant-ui/elements/composer-chrome", () => ({}));
jest.mock("@/components/assistant-ui/elements/composer-project-mention", () => ({}));
jest.mock("@/components/assistant-ui/elements/follow-up-suggestions.aui", () => ({}));
jest.mock("@/components/assistant-ui/elements/ios-keyboard-layout.aui", () => ({}));
jest.mock("@/components/assistant-ui/elements/citation", () => ({}));
jest.mock("@/components/assistant-ui/elements/file", () => ({}));
jest.mock("@/components/assistant-ui/elements/image", () => ({}));
jest.mock("@/components/assistant-ui/elements/markdown-text", () => ({}));
jest.mock("@/components/assistant-ui/elements/waiting-action-card", () => ({}));
jest.mock("@/components/assistant-ui/elements/thread-edge-fades", () => ({}));
jest.mock("@/components/assistant-ui/elements/typing-indicator", () => ({}));
jest.mock("@/components/assistant-ui/elements/coder-receipt", () => ({}));
jest.mock("@/components/assistant-ui/elements/deploy-watch-card", () => ({}));
jest.mock("@/components/json-render/chat-json-render", () => ({}));
jest.mock("@/components/home/home-overview-pages", () => ({}));
jest.mock("@/components/home/home-walkthrough", () => ({}));
jest.mock("@/components/ui/liquid-glass", () => ({}));
jest.mock("@/src/keyboard-controller", () => ({}));
jest.mock("@/src/keyboard-motion", () => ({}));
jest.mock("@/src/navigation-theme", () => ({}));
jest.mock("expo-router", () => ({}));

const mockMounts: unknown[] = [];
const mockChat = {
  activeChatId: "one",
  store: { subscribe: () => () => {}, snapshot: { status: "busy" } },
};
const part = (toolCallId: string) => ({
  type: "tool-call", toolName: "researcher", toolCallId,
  args: { message: `Research ${toolCallId}` },
  status: { type: "complete" }, result: { status: "working", taskId: `task-${toolCallId}` },
});
const mockMessage = {
  id: "message", role: "assistant", status: { type: "running" },
  parts: [] as (ReturnType<typeof part> | { type: "text"; text: string })[],
};
const now = Date.parse("2026-10-15T15:00:00.000Z");
const start = (callId: string, at = now) => ({
  type: "task.started", meta: { at: new Date(at).toISOString() },
  data: { name: "researcher", taskId: `task-${callId}`, startedBy: { callId } },
});
const end = (callId: string, outcome = "completed") => ({
  type: "task.ended", meta: { at: new Date(now + 5000).toISOString() },
  data: { taskId: `task-${callId}`, outcome },
});
const frame = (events: unknown[], conversation = {} as Partial<ChatConversation>, show = true) => (
  <EveEventsProvider events={events}>
    <SubagentRunsProvider>
      <ConversationProvider conversation={{ messages: [], ...conversation }} waitKind={null}>
        {show && <AssistantMessage />}
      </ConversationProvider>
    </SubagentRunsProvider>
  </EveEventsProvider>
);

beforeEach(() => {
  jest.useFakeTimers({ now });
  mockMounts.length = 0;
  mockChat.activeChatId = "one";
  mockChat.store.snapshot.status = "busy";
  mockMessage.parts = [part("a")];
});
afterEach(() => { jest.useRealTimers(); });

test("new parent deltas do not remount a live card or replay enter", async () => {
  const started = start("a");
  const screen = await render(frame([started]));
  for (const text of ["A", "Answer ", "Answer streaming"]) {
    mockMessage.parts = [part("a"), { type: "text", text }];
    await screen.rerender(frame([started, { type: "content.delta", data: { text } }]));
  }
  expect(mockMounts).toHaveLength(1);
  await screen.rerender(frame([started], {}, false));
  await screen.rerender(frame([started]));
  expect(mockMounts[1]).toBeUndefined();
});

test("a working receipt stays live before events arrive", async () => {
  const screen = await render(frame([]));
  expect(screen.getByText("Working…")).toBeVisible();
});

test("a card survives an earlier text part becoming visible and a shifted part index", async () => {
  const events = [start("a")];
  mockMessage.parts = [{ type: "text", text: "" }, part("a")];
  const screen = await render(frame(events));
  mockMessage.parts = [{ type: "text", text: "Parent update " }, part("a")];
  await screen.rerender(frame(events));
  mockMessage.parts = [part("a")];
  await screen.rerender(frame(events));
  expect(screen.getAllByText("Working…")).toHaveLength(1);
  expect(mockMounts).toHaveLength(1);
});

test("a resolved or superseded prompt disappears", async () => {
  const started = start("a");
  const wait = { messages: [{ role: "assistant", parts: [{
    type: "tool", callId: "a", name: "researcher", state: "running",
    interaction: { status: "open", interactionId: "q", request: { kind: "question", prompt: "Which site?" } },
  }] }] } as unknown as ChatConversation;
  const screen = await render(frame([started], wait));
  expect(screen.getByText("Which site?")).toBeVisible();
  await screen.rerender(frame([started]));
  expect(screen.queryByText("Which site?")).toBeNull();
  await screen.rerender(frame([started, end("a")], wait));
  expect(screen.queryByText("Which site?")).toBeNull();
});

test("a stale undelivered run has no timer and can still recover", async () => {
  const old = start("a", now - (STALE_REVIEW_S + 1) * 1000);
  const screen = await render(frame([old]));
  expect(screen.getByText(/interrupted/)).toBeVisible();
  const timeout = jest.spyOn(global, "setTimeout");
  await screen.rerender(frame([old, { type: "content.delta" }]));
  const delays = timeout.mock.calls.map(([, delay]) => delay);
  timeout.mockRestore();
  expect(delays).not.toContain(50);
  await screen.rerender(frame([old, end("a")]));
  expect(screen.queryByText(/interrupted/)).toBeNull();
});

test("past deadlines cannot mask a later stale deadline; the clock stops on settlement", async () => {
  const a = start("a", now - (STALE_REVIEW_S + 1) * 1000);
  const b = start("b", now - (STALE_REVIEW_S - 2) * 1000);
  mockMessage.parts = [part("a"), part("b")];
  const screen = await render(frame([a, b]));
  expect(screen.getAllByText(/interrupted/)).toHaveLength(1);
  await act(async () => { jest.advanceTimersByTime(2100); });
  expect(screen.getAllByText(/interrupted/)).toHaveLength(2);
  await screen.rerender(frame([a, b, end("b")]));
  expect(screen.getAllByText(/interrupted/)).toHaveLength(1);
  expect(screen.getByText("30m 3s")).toBeVisible();
  await act(async () => { jest.advanceTimersByTime(5000); });
  expect(screen.getByText("30m 3s")).toBeVisible();
  expect(mockMounts).toHaveLength(2);
});

test("historical and resuming cards do not enter, and frozen time survives a remount", async () => {
  const events = [start("a"), end("a")];
  const screen = await render(frame(events));
  expect(mockMounts[0]).toBeUndefined();
  expect(screen.getByText("5.0s")).toBeVisible();
  await act(async () => { jest.advanceTimersByTime(5000); });
  mockChat.store.snapshot.status = "resuming";
  mockMessage.parts = [part("a"), part("b")];
  await screen.rerender(frame([...events, start("b")]));
  expect(mockMounts[1]).toBeUndefined();
  await screen.rerender(frame(events, {}, false));
  mockMessage.parts = [part("a")];
  await screen.rerender(frame(events));
  expect(screen.getByText("5.0s")).toBeVisible();
});

test("parallel lanes keep independent activity across gaps, resuming, and a chat change", async () => {
  const a = start("a");
  const b = start("b");
  const child = { agents: { child: {
    callId: "a", owner: { callId: "a" }, sessionId: "child",
    observation: { status: "following", conversation: { messages: [
      { role: "assistant", parts: [{ type: "reasoning", text: "**Reading docs**\n", state: "streaming" }] },
    ] } },
  } } } as unknown as ChatConversation;
  const screen = await render(frame([a], child));
  expect(screen.getByText("Reading docs")).toBeVisible();
  mockMessage.parts = [part("a"), part("b")];
  await screen.rerender(frame([a, b]));
  expect(screen.getByText("Reading docs")).toBeVisible();
  expect(screen.getByText("Working…")).toBeVisible();
  expect(mockMounts).toEqual([undefined, "enter"]);
  mockMessage.parts = [part("b"), part("a")];
  await screen.rerender(frame([a, b]));
  expect(screen.getByText("Reading docs")).toBeVisible();
  expect(mockMounts).toHaveLength(2);
  const completed = [a, b, end("b", "cancelled")];
  await screen.rerender(frame(completed));
  mockChat.store.snapshot.status = "resuming";
  await screen.rerender(frame([]));
  expect(screen.getByText(/Run canceled/)).toBeVisible();
  expect(mockMounts).toHaveLength(2);
  mockChat.activeChatId = "two";
  await screen.rerender(frame([a, b]));
  expect(screen.queryByText("Reading docs")).toBeNull();
  expect(screen.queryByText(/Run canceled/)).toBeNull();
  expect(screen.getAllByText("Working…")).toHaveLength(2);
});

test("a terminal parent overrides a working receipt, including a stale child wait", async () => {
  const events = [start("a")];
  const screen = await render(frame(events));
  for (const state of ["cancelled", "failed", "rejected"]) {
    const conversation = {
      messages: [{ role: "assistant", parts: [{
        type: "tool", name: "researcher", callId: "a", state,
        interaction: { status: "open", interactionId: "q", request: { kind: "question", prompt: "Which site?" } },
      }] }],
    } as unknown as ChatConversation;
    await screen.rerender(frame(events, conversation));
    expect(screen.queryByText("Working…")).toBeNull();
    expect(screen.queryByText("Which site?")).toBeNull();
    expect(screen.getByText(state === "cancelled" ? /Run canceled/ : /interrupted/)).toBeVisible();
  }
});
