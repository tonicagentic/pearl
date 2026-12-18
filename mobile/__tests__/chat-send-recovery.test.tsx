import { act, renderHook } from "@testing-library/react-native";
import type { AppendMessage } from "@assistant-ui/react-native";
import type { SessionStore } from "eve/client";
import {
  useChatSendPipeline,
  useChatSendState,
  type UseChatSendPipelineInput,
} from "../components/chat/use-chat-send-pipeline";
import { SendDenied, sendRequest } from "../src/chat/send-request";
import { clearPendingAttachments } from "../src/pending-attachments";

jest.mock("expo-crypto", () => ({ randomUUID: () => jest.requireActual("node:crypto").randomUUID() }));
jest.mock("expo-haptics", () => ({ impactAsync: async () => {}, ImpactFeedbackStyle: { Light: "light" } }));
jest.mock("@assistant-ui/react-native", () => ({ MessageNotSentError: class extends Error {} }));
jest.mock("@/src/pending-attachments", () => ({ clearPendingAttachments: jest.fn(), chatAttachmentKey: jest.fn() }));
jest.mock("@/src/turn-client-context", () => ({ buildTurnClientContext: () => ({}) }));
jest.mock("../../lib/chat/eve-session-recovery", () => ({
  isEveSessionInactive: (error?: Error) => error?.message === "expired",
}));
jest.mock("eve/events", () => ({
  activeTurn: () => undefined, delivery: () => undefined, session: () => ({ status: "open" }),
  openInteractions: () => [{ interactionId: "q", request: {
    kind: "approval", options: [{ id: "approve" }, { id: "deny" }],
  } }],
}));

async function setup() {
  const snapshot = {
    view: {}, status: "idle", session: { sessionId: "old" } as { sessionId: string } | undefined,
    events: [{ type: "turn.settled" }], messages: [{ role: "assistant", parts: [] }],
  };
  const send = jest.fn();
  const reconnect = jest.fn(async () => true);
  const store = { snapshot, send, resume: jest.fn(async () => {}) } as unknown as SessionStore;
  const recoverDeadSession = jest.fn(() => {
    Object.assign(snapshot, { session: undefined, messages: [], events: [] });
    return true;
  });
  const input = {
    store, reconnect, recoverDeadSession, projectedMessages: [], activeChatId: "chat",
    wasSendPrepared: () => true, clearPendingMessage: jest.fn(), clearSessionRecovery: jest.fn(),
    ensureProjectForPlanMode: async () => null, gate: { getBlock: () => null, block: null },
    answerSessionId: "old",
    pendingApprovals: [{ requestId: "q", kind: "approval", options: [{ id: "approve" }, { id: "deny" }] }],
  };
  const hook = await renderHook(() => {
    const sendState = useChatSendState({ store, snapshot: store.snapshot });
    const pipeline = useChatSendPipeline({ ...input, sendState } as unknown as UseChatSendPipelineInput);
    return { ...pipeline, ...sendState };
  });
  return { ...hook, snapshot, send, reconnect, recoverDeadSession };
}

const photo = {
  content: [{ type: "text", text: "photo" }],
  attachments: [{
    type: "image", name: "photo.png", contentType: "image/png", status: { type: "complete" },
    content: [{ type: "image", image: "https://example.com/photo.png" }],
  }],
} as unknown as AppendMessage;

beforeEach(() => jest.clearAllMocks());

it("uses the live approval's declared deny option for boolean refusals", async () => {
  const { result, send } = await setup();
  send.mockResolvedValue({ sessionId: "old", deliveryId: "accepted" });
  await act(async () => result.current.adapter.onRespondToToolApproval({ approvalId: "q", approved: false }));
  expect(send.mock.calls[0][0].answers).toEqual([{ interactionId: "q", optionId: "deny" }]);
});

it("does not apply a captured approval handler to a replacement with the same request id", async () => {
  const { result, snapshot, send } = await setup();
  const respond = result.current.adapter.onRespondToToolApproval;
  snapshot.session = { sessionId: "replacement" };
  await expect(respond({ approvalId: "q", approved: true, text: "approved" }))
    .rejects.toThrow("no longer active");
  expect(send).not.toHaveBeenCalled();
});

it("keeps attachment identity and rebases an uncertain preview until late confirmation", async () => {
  const { result, snapshot, send, reconnect, rerender, recoverDeadSession } = await setup();
  send.mockRejectedValueOnce(new Error("expired")).mockImplementationOnce(async () => {
    snapshot.session = { sessionId: "replacement" };
    throw new Error("lost acknowledgement");
  });
  await act(async () => result.current.adapter.onNew(photo));
  expect(recoverDeadSession).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]![0]).toBe(send.mock.calls[0]![0]);
  expect(result.current.localSend).toMatchObject({ phase: "uncertain", baseline: 0, eventBaseline: 0 });
  expect(sendRequest(result.current.localSend!.preview)).toBe(sendRequest(send.mock.calls[0]![0]));
  expect(result.current.attachmentHolds).toMatchObject([{ baseline: 0, preview: { attachments: photo.attachments } }]);
  expect(clearPendingAttachments).not.toHaveBeenCalled();
  reconnect.mockImplementationOnce(async () => {
    snapshot.events.push({ type: "delivery.consumed" });
    return true;
  });
  await act(async () => result.current.resendStoredMessage());
  await rerender(undefined);
  expect(send).toHaveBeenCalledTimes(2);
  expect(result.current.localSend).toBeNull();
  snapshot.events = [];
  await rerender(undefined);
  expect(result.current.localSend).toBeNull();
});

it("returns a known-unsent draft and keeps its attachments after recovery is denied", async () => {
  const { result, send } = await setup();
  send.mockRejectedValueOnce(new Error("expired")).mockRejectedValueOnce(new SendDenied("Not saved", 409));
  await act(async () => {
    await expect(result.current.adapter.onNew(photo)).rejects.toThrow("Not saved");
  });
  expect(result.current.localSend).toBeNull();
  expect(result.current.attachmentHolds).toHaveLength(0);
  expect(clearPendingAttachments).not.toHaveBeenCalled();
});

it("revalidates an unconfirmed cold POST before allowing manual resend", async () => {
  const { result, snapshot, send, reconnect } = await setup();
  snapshot.session = undefined;
  send.mockRejectedValue(new Error("lost response"));
  await act(async () => result.current.adapter.onNew(photo));
  reconnect.mockImplementationOnce(async () => {
    snapshot.session = { sessionId: "already-bound" };
    return true;
  });
  await act(async () => result.current.resendStoredMessage());
  expect(reconnect).toHaveBeenCalledTimes(1);
  await act(async () => result.current.resendStoredMessage());
  expect(send).toHaveBeenCalledTimes(1);
  expect(result.current.localSend?.phase).toBe("uncertain");
});

it("a lost receipt followed by expiry leaves a reviewable draft without resending", async () => {
  const { result, snapshot, send, rerender } = await setup();
  send.mockRejectedValueOnce(new Error("lost response"));
  await act(async () => result.current.adapter.onNew(photo));
  expect(result.current.reviewOnly).toBe(false);
  snapshot.session = undefined;
  await rerender(undefined);
  expect(result.current.reviewOnly).toBe(true);
  expect(result.current.localSend?.preview.attachments).toEqual(photo.attachments);
  await act(async () => result.current.releaseReviewedDraft());
  expect(result.current.localSend).toBeNull();
  expect(result.current.attachmentHolds).toHaveLength(0);
  expect(clearPendingAttachments).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledTimes(1);
});
