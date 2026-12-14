import { act, renderHook } from "@testing-library/react-native";
import type { ThreadMessageLike } from "@assistant-ui/react-native";
import type { SessionStoreSnapshot } from "eve/client";
import { createThreadSnapshotSelector } from "../src/chat/thread-snapshot";
import { overlayRevision, useLiveReplyOverlay } from "../components/chat/use-live-reply-overlay";
import {
  __resetLiveReplyTextForTests,
  flushLiveReplyPublish,
  pushLiveReplyDelta,
  useLivePartText,
} from "../src/live-reply-text";
import {
  beginLiveTrace, finishLiveTrace, traceLiveCommit, traceLiveDelta, traceLiveSync, traceLiveTick,
} from "../src/stream-trace";

const store = {};
function base(text: string): ThreadMessageLike[] {
  return [{
    role: "assistant",
    status: { type: "running" },
    metadata: { custom: { turnId: "turn" } },
    content: [{ type: "text", id: "p", text }],
  }];
}

afterEach(__resetLiveReplyTextForTests);

it("skips only snapshot growth already delivered to a matching live leaf", () => {
  const delta = { type: "content.delta", scope: { turnId: "t" }, data: { partId: "p" } };
  const snapshot = (text: string, count: number) => ({
    status: "busy", agents: {}, events: Array(count).fill(delta),
    messages: [{ role: "assistant", id: "answer", metadata: { status: "streaming", turnId: "t" },
      parts: [{ type: "text", id: "p", text }] }],
  } as unknown as SessionStoreSnapshot);
  const read = createThreadSnapshotSelector<SessionStoreSnapshot>(store);
  const start = snapshot("Hello ", 1);
  expect(read(start)).toBe(start);
  pushLiveReplyDelta(store, { turnId: "t", partId: "p", delta: "Hello there" });
  const extension = snapshot("Hello there", 2);
  expect(read(extension)).toBe(start);
  expect(read(extension)).toBe(start);
  const missing = snapshot("Hello there!", 3);
  expect(read(missing)).toBe(missing);
  const tool = { ...missing, events: [...missing.events, { type: "call.started" }] } as SessionStoreSnapshot;
  expect(read(tool)).toBe(tool);
  const settled = { ...tool, status: "idle" as const };
  expect(read(settled)).toBe(settled);
});

it("projects new parts and the first painted word but updates only the mounted leaf thereafter", async () => {
  pushLiveReplyDelta(store, { turnId: "turn", partId: "p", delta: "Hello " });
  expect(overlayRevision(store, base("Hel"))).toBeGreaterThan(0);
  const rows = base("Hello ");
  const project = jest.fn(() => rows);
  const { result } = await renderHook(() => {
    const projected = useLiveReplyOverlay(store, [], rows);
    project();
    return projected;
  });
  const leaf = await renderHook(() => useLivePartText(store, "turn", "p", "Hello "));
  const other = await renderHook(() => useLivePartText(store, "other", "p", "Hi"));
  const count = project.mock.calls.length;
  await act(() => {
    pushLiveReplyDelta(store, { turnId: "turn", partId: "p", delta: "world" });
    flushLiveReplyPublish(store);
  });
  expect(project).toHaveBeenCalledTimes(count);
  expect(result.current).toBe(rows);
  expect(leaf.result.current).toBe("Hello world");
  expect(other.result.current).toBe("Hi");
  await act(() => {
    pushLiveReplyDelta(store, { turnId: "turn", partId: "next", delta: "Another" });
    flushLiveReplyPublish(store);
  });
  expect(result.current[0]?.content).toHaveLength(2);
});

it("measures all arrivals covered by each commit and isolates stores without logging answer data", () => {
  const clock = jest.spyOn(performance, "now").mockReturnValue(0);
  try {
    beginLiveTrace(store, true);
    traceLiveDelta(store, "p", 5);
    clock.mockReturnValue(6);
    traceLiveDelta(store, "p", 2);
    traceLiveTick(store, "boundaries");
    traceLiveTick(store, "publishes");
    traceLiveSync(store, 2, true);
    traceLiveCommit({}, "p", 7);
    clock.mockReturnValue(20);
    traceLiveCommit(store, "p", 7);
    expect(finishLiveTrace(store)).toMatchObject({
      commits: 1, boundaries: 1, publishes: 1, combined: 1, requests: 1, deltas: 2,
      uncommitted: 0, commitP95Ms: 20, arrivalGapP95Ms: 6,
    });
  } finally {
    clock.mockRestore();
  }
});
