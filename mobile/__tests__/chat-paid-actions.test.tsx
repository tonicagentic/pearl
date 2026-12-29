import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import type { AppendMessage } from "@assistant-ui/react-native";
import { router } from "expo-router";
import { ComposerAccessNotice } from "../components/chat/composer-access-notice";
import { UsageLimitCard } from "../components/chat/usage-limit-card";
import { usageLimitPrompt } from "@/lib/billing/usage-limit-prompt";
import { useChatSendPipeline, type UseChatSendPipelineInput } from "../components/chat/use-chat-send-pipeline";
import { SendDenied, sendRequest } from "../src/chat/send-request";
import { paidActionBlock, paidActionMessage, type PaidActionBlock } from "../src/chat/paid-action";
import { classifyThreadNotice } from "../src/chat/thread-notice";
import { fetchLiveToken } from "../src/live-token-client";
import { runAskPearl, type AskPearlContext } from "../src/live-chat-tool-exec";
import { sendWithRetry, type SendRetryContext } from "../src/send-retry";

jest.mock("expo-crypto", () => ({ randomUUID: () => jest.requireActual("node:crypto").randomUUID() }));
jest.mock("@/src/pending-attachments", () => ({ clearPendingAttachments: jest.fn(), chatAttachmentKey: jest.fn() }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("@assistant-ui/react-native", () => ({ MessageNotSentError: class extends Error {} }));
jest.mock("@/src/eve-transport", () => ({ AGENT_URL: "https://test.invalid", getAuthCookie: () => null }));
jest.mock("@/src/chats-client", () => ({}));
jest.mock("../../lib/chat/eve-session-recovery", () => ({
  isEveSessionInactive: (error?: Error) => error?.name === "SessionNotActiveError",
}));
jest.mock("@/src/turn-client-context", () => ({ buildTurnClientContext: () => ({}) }));
jest.mock("@/src/model-selection", () => ({ DEFAULT_MODEL_KEY: "auto", getModelSelection: () => "auto" }));
jest.mock("@/src/remote-agent-selection", () => ({ getRemoteAgentSelection: () => null }));
jest.mock("expo-haptics", () => ({ impactAsync: async () => {}, ImpactFeedbackStyle: { Light: "light" } }));

function gate(block: PaidActionBlock | null) {
  return { block, getBlock: jest.fn(() => block), refresh: jest.fn(async () => {}) };
}

function retryContext(block: PaidActionBlock | null) {
  const send = jest.fn();
  const ctx: SendRetryContext = {
    store: { snapshot: { events: [], messages: [], view: {} }, send } as unknown as SendRetryContext["store"],
    offline: block === "offline",
    gate: gate(block),
    wasSendPrepared: jest.fn(() => false),
    recoverDeadSession: jest.fn(() => false),
    clearPendingMessage: jest.fn(),
    clearSessionRecovery: jest.fn(),
  };
  return { ctx, send };
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it("offers a spend-cap raise from the usage limit card", async () => {
  const onRaiseCap = jest.fn();
  const prompt = usageLimitPrompt(
    {
      allowed: false,
      enabled: true,
      reason: "cap_reached",
      canManageCap: true,
      usageCapCents: 10_000,
      spentCents: 10_000,
      periodEnd: "2026-04-01T00:00:00.000Z",
      paymentProvider: "stripe",
    },
    "ios",
  );
  if (prompt?.kind !== "raise-cap") throw new Error("expected a raise-cap prompt");
  await render(
    <UsageLimitCard
      prompt={prompt}
      pending={null}
      error={null}
      onUpgrade={jest.fn()}
      onRaiseCap={onRaiseCap}
      onBuyPack={jest.fn()}
      onEnableExtended={jest.fn()}
    />,
  );
  await fireEvent.press(screen.getByRole("button", { name: "Add $25" }));
  expect(onRaiseCap).toHaveBeenCalledWith(12_500);
  expect(screen.getByText(/usage spend cap/)).toBeTruthy();
});

it("offers App Store packs when an Apple plan is capped", async () => {
  const onBuyPack = jest.fn();
  const prompt = usageLimitPrompt(
    {
      allowed: false,
      enabled: true,
      reason: "cap_reached",
      canManageCap: false,
      paymentProvider: "apple",
      hasAppleSubscription: true,
      usageCapCents: 1_000,
      spentCents: 1_000,
    },
    "ios",
  );
  if (prompt?.kind !== "apple-packs") throw new Error("expected pack actions");
  await render(
    <UsageLimitCard
      prompt={prompt}
      pending={null}
      error={null}
      onUpgrade={jest.fn()}
      onRaiseCap={jest.fn()}
      onBuyPack={onBuyPack}
      onEnableExtended={jest.fn()}
    />,
  );
  await fireEvent.press(screen.getByRole("button", { name: "$10 usage credits" }));
  expect(onBuyPack).toHaveBeenCalledWith("pearl_usage_10");
});

it("points capped users to billing, and explains that offline drafts need a manual send", async () => {
  const onSignup = jest.fn();
  await render(<ComposerAccessNotice gate={gate("billing")} onSignup={onSignup} />);
  await fireEvent.press(screen.getByRole("button", { name: "View billing" }));
  expect(router.push).toHaveBeenCalledWith("/settings/billing");
  await screen.rerender(
    <ComposerAccessNotice
      gate={gate("billing")}
      onSignup={onSignup}
      message="Subscribe to Pearl to keep chatting. $29.99/month includes $10 of usage."
    />,
  );
  expect(screen.getByText(/Subscribe to Pearl to keep chatting/)).toBeTruthy();
  await screen.rerender(<ComposerAccessNotice gate={gate("offline")} onSignup={onSignup} />);
  expect(screen.getByText(/Keep drafting/)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  await screen.rerender(<ComposerAccessNotice gate={gate("signup")} onSignup={onSignup} />);
  await fireEvent.press(screen.getByRole("button", { name: "Sign up" }));
  expect(onSignup).toHaveBeenCalled();
});

it.each(["offline", "billing", "signup"] as const)("keeps the thread editable but blocks every dispatch while %s", async (block) => {
  const { ctx, send } = retryContext(block);
  const fetch = jest.spyOn(global, "fetch");
  const setLocalSends = jest.fn();
  const ensureProjectForPlanMode = jest.fn();
  const inputs = {
    ...ctx, ensureProjectForPlanMode,
    setSignupOpen: jest.fn(), status: "idle", unresolvedSend: false,
    projectedMessages: [{ role: "assistant", content: "Saved" }],
    sendState: { localSend: { outgoing: "old" }, setLocalSends },
  };
  for (const isJob of [false, true]) {
    const { result, rerender } = await renderHook(
      (access: typeof ctx.gate) => useChatSendPipeline({
        ...inputs, gate: access, isJob,
      } as unknown as UseChatSendPipelineInput),
      { initialProps: ctx.gate },
    );
    const { adapter, answerInteraction, resendStoredMessage } = result.current;
    expect(adapter.messages).toBe(inputs.projectedMessages);
    expect(adapter.isDisabled).toBe(false);
    expect(adapter.isSendDisabled).toBe(true);
    await expect(adapter.onNew({} as AppendMessage)).rejects.toThrow(paidActionMessage[block]);
    await expect(answerInteraction({ interactionId: "a" })).rejects.toThrow(paidActionMessage[block]);
    await expect(adapter.onRespondToToolApproval({ approvalId: "a" })).rejects.toThrow(paidActionMessage[block]);
    await resendStoredMessage();
    await rerender(gate(null));
    expect(result.current.adapter.isSendDisabled).toBe(false);
  }
  await expect(sendWithRetry(ctx, { message: "old" })).resolves.toMatchObject({
    outcome: "failed", uncertain: false, blocked: true,
  });
  await expect(fetchLiveToken(ctx.gate)).rejects.toThrow(paidActionMessage[block]);
  await expect(runAskPearl({ gate: ctx.gate } as AskPearlContext, { message: "hi" }))
    .resolves.toMatchObject({ status: "error", error: paidActionMessage[block] });
  expect(ensureProjectForPlanMode).not.toHaveBeenCalled();
  expect(setLocalSends).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("checks access again after retry backoff and never sends on recovery", async () => {
  jest.useFakeTimers();
  const { ctx, send } = retryContext(null);
  send.mockRejectedValueOnce(new Error("prepare failed"));
  const pending = sendWithRetry(ctx, { message: "hello" });
  await jest.advanceTimersByTimeAsync(1);
  jest.mocked(ctx.gate.getBlock).mockReturnValue("billing");
  await jest.advanceTimersByTimeAsync(400);
  await expect(pending).resolves.toMatchObject({ blocked: true });
  jest.mocked(ctx.gate.getBlock).mockReturnValue(null);
  await jest.runAllTimersAsync();
  expect(send).toHaveBeenCalledTimes(1);
});

it("voice retries only an explicit rejection, never a timeout with a concurrent stream error", async () => {
  for (const rejected of [true, false]) {
    const { ctx, send } = retryContext(null);
    const error = Object.assign(new Error("inactive"), { name: "SessionNotActiveError" });
    Object.assign(ctx.store.snapshot, { session: { sessionId: "old" } });
    send.mockImplementationOnce(async () => {
      Object.assign(ctx.store.snapshot, { error });
      throw rejected ? error : new Error("timeout");
    }).mockResolvedValueOnce({
      deliveryId: "accepted", sessionId: "new", result: async () => ({ status: "completed", reply: "Done" }),
    });
    const recoverDeadSession = jest.fn(() => {
      Object.assign(ctx.store.snapshot, { session: undefined, error: undefined });
      return true;
    });
    const result = await runAskPearl({
      ...ctx, recoverDeadSession, getStore: () => ctx.store, getActiveChatId: () => "chat",
      activeProjectId: null, selectChat: async () => true,
    }, { message: "Continue" });
    expect(result.status).toBe(rejected ? "ok" : "error");
    expect(send).toHaveBeenCalledTimes(rejected ? 2 : 1);
    expect(recoverDeadSession).toHaveBeenCalledTimes(rejected ? 1 : 0);
    expect(ctx.clearSessionRecovery).toHaveBeenCalledTimes(rejected ? 1 : 0);
  }
});

it("refreshes on a durable denial instead of retrying an unprepared send", async () => {
  const { ctx, send } = retryContext(null);
  send.mockRejectedValue({ status: 402, retryable: true });
  await expect(sendWithRetry(ctx, { message: "hello" })).resolves.toMatchObject({
    outcome: "failed", uncertain: false, blocked: true,
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(ctx.gate.refresh).toHaveBeenCalledTimes(1);
  expect(ctx.gate.refresh).toHaveBeenCalledWith("denied");
  expect(ctx.clearPendingMessage).toHaveBeenCalledWith(ctx.store, "denied");
});

it("honors an accepted queue receipt without replaying after a stale snapshot error", async () => {
  const { ctx, send } = retryContext(null);
  send.mockResolvedValue({ sessionId: "s", deliveryId: "d" });
  Object.assign(ctx.store.snapshot, { error: new Error("stale error") });
  await expect(sendWithRetry(ctx, { message: "hello", turnPolicy: "queue" }))
    .resolves.toEqual({ outcome: "accepted", deliveryId: "d" });
  expect(send).toHaveBeenCalledTimes(1);
  expect(ctx.clearPendingMessage).toHaveBeenCalledTimes(1);
});

it("never repeats a prepared turn after a transport timeout", async () => {
  const { ctx, send } = retryContext(null);
  jest.mocked(ctx.wasSendPrepared).mockReturnValue(true);
  Object.assign(ctx.store.snapshot, { error: { status: 402 } }); // Previous attempt.
  send.mockRejectedValue(new Error("network timeout"));
  await expect(sendWithRetry(ctx, { message: "hello" })).resolves.toMatchObject({
    outcome: "failed", uncertain: true,
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(ctx.clearPendingMessage).not.toHaveBeenCalled();
});

it("refreshes on a voice denial without retrying token creation", async () => {
  const access = gate(null);
  const fetch = jest.spyOn(global, "fetch").mockResolvedValue({
    ok: false, status: 402, json: async () => ({ reason: "trial_cap_reached" }),
  } as Response);
  await expect(fetchLiveToken(access)).rejects.toThrow(paidActionMessage.billing);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(access.refresh).toHaveBeenCalledTimes(1);
  expect(access.refresh).toHaveBeenCalledWith("denied");
});

it("sends attachments directly through eve with optimistic feedback", async () => {
  const { ctx, send } = retryContext(null);
  const setLocalSends = jest.fn();
  const { result } = await renderHook(() => useChatSendPipeline({
    ...ctx, activeChatId: null, status: "idle",
    ensureProjectForPlanMode: async () => null,
    sendState: {
      setLocalSends, setSendError: jest.fn(), setAttachmentHoldsByStore: jest.fn(),
      beginExpectedReply: jest.fn(), acceptExpectedReply: jest.fn(), forgetExpectedReply: jest.fn(),
    },
  } as unknown as UseChatSendPipelineInput));
  send.mockImplementation(async () => {
    Object.assign(ctx.store.snapshot, { events: [{ type: "delivery.consumed", data: { deliveryId: "d" } }] });
    return { deliveryId: "d", sessionId: "s" };
  });
  await act(async () => result.current.adapter.onNew({
    content: [],
    attachments: [{
      name: "hello.png", type: "image", contentType: "image/png",
      status: { type: "complete" }, content: [{ type: "image", image: "https://example.com/hello.png" }],
    }],
  } as unknown as AppendMessage));
  expect(send).toHaveBeenCalledTimes(1);
  const payload = send.mock.calls[0]![0];
  expect(sendRequest(payload).kind).toBe("chat");
  expect(payload.message[1]).toMatchObject({ type: "file", filename: "hello.png" });
  expect(setLocalSends.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0]!);
});

it("never retries a denied prepare request", async () => {
  const { ctx, send } = retryContext(null);
  send.mockRejectedValue(new SendDenied("Retry in 45s.", 429));
  await expect(sendWithRetry(ctx, { message: "hello" })).resolves.toMatchObject({
    outcome: "failed", uncertain: false, message: "Retry in 45s.",
  });
  expect(send).toHaveBeenCalledTimes(1);
});

it("only offers draft review for a recovered pending marker, even across reconnect or upgrade", () => {
  const onReviewPending = jest.fn();
  const onResend = jest.fn();
  for (const [offline, billingReady] of [[true, false], [false, false], [false, true]]) {
    const block = paidActionBlock({ offline, billingReady, needsSignup: false });
    const notice = classifyThreadNotice({
      offline, sendBlocked: Boolean(block), pendingMessage: "carry out",
      hasLocalSend: false, hasLoadedHistory: false, sendPreparing: false,
      connectionError: null, persistenceError: null, sendError: null, canResend: false,
      showReplyInterrupted: false, unifiedEveError: null, onReviewPending, onResend,
    });
    expect(notice).toMatchObject({ kind: "error", actionLabel: "Review draft" });
    if (!block && notice?.kind === "error") notice.onRetry?.();
  }
  expect(onReviewPending).toHaveBeenCalledTimes(1);
  expect(onReviewPending).toHaveBeenCalledWith("carry out");
  expect(onResend).not.toHaveBeenCalled();
});
