import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import type { AppendMessage } from "@assistant-ui/react-native";
import { router } from "expo-router";
import { ComposerAccessNotice } from "../components/chat/composer-access-notice";
import { useChatSendPipeline, type UseChatSendPipelineInput } from "../components/chat/use-chat-send-pipeline";
import { useQuickPathStream, type QuickPathSendContext } from "../components/chat/use-quick-path-stream";
import { paidActionBlock, paidActionMessage, type PaidActionBlock } from "../src/chat/paid-action";
import { classifyThreadNotice } from "../src/chat/thread-notice";
import { fetchLiveToken } from "../src/live-token-client";
import { runAskPearl, type AskPearlContext } from "../src/live-chat-tool-exec";
import { sendWithRetry, type SendRetryContext } from "../src/send-retry";
import { setEphemeralMode } from "../src/ephemeral-mode";
import * as quickStream from "../../lib/chat/quick-path-stream";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("@assistant-ui/react-native", () => ({ MessageNotSentError: class extends Error {} }));
jest.mock("@/src/eve-transport", () => ({ AGENT_URL: "https://test.invalid", getAuthCookie: () => null }));
jest.mock("@/src/chats-client", () => ({}));
jest.mock("../../lib/chat/eve-session-recovery", () => ({ isEveSessionInactive: () => false }));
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
    store: { snapshot: { events: [] }, send } as unknown as SendRetryContext["store"],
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
  setEphemeralMode(false);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it("points capped users to billing, and explains that offline drafts need a manual send", async () => {
  const onSignup = jest.fn();
  await render(<ComposerAccessNotice gate={gate("billing")} onSignup={onSignup} />);
  await fireEvent.press(screen.getByRole("button", { name: "View billing" }));
  expect(router.push).toHaveBeenCalledWith("/settings/billing");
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
  const runQuickPathIfEligible = jest.fn();
  const setLocalSends = jest.fn();
  const ensureProjectForPlanMode = jest.fn();
  const inputs = {
    ...ctx, runQuickPathIfEligible, ensureProjectForPlanMode,
    setSignupOpen: jest.fn(), status: "idle", unresolvedSend: false,
    quickStreamActive: false, projectedMessages: [{ role: "assistant", content: "Saved" }],
    sendState: { localSend: { outgoing: "old" }, setLocalSends },
  };
  for (const lane of ["quick", "durable"]) {
    const { result, rerender } = await renderHook(
      (access: typeof ctx.gate) => useChatSendPipeline({
        ...inputs, gate: access, lane,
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
  expect(runQuickPathIfEligible).not.toHaveBeenCalled();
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

it("keeps temporary follow-ups in memory and never submits them as saved quick messages", async () => {
  setEphemeralMode(true);
  const { ctx } = retryContext(null);
  const fetch = jest.spyOn(global, "fetch").mockResolvedValue({ ok: true, status: 200 } as Response);
  const appended = [
    { id: "new", role: "user", text: "again" },
    { id: "answer", role: "assistant", text: "hi" },
  ] as const;
  jest.spyOn(quickStream, "readQuickPathStream").mockResolvedValue({
    outcome: "answered", chatId: "", turns: appended,
  });
  const prior = Array.from({ length: 14 }, (_, i) => ({
    id: `${i}`, role: i % 2 ? "assistant" : "user", text: `line ${i}`,
  }));
  const quick = {
    ...ctx, activeChatId: null, quickTurns: prior, slowLink: true, setQuickTurns: jest.fn(),
    bindQuickChat: jest.fn(), patchChatMeta: jest.fn(), reportNetworkSuccess: jest.fn(),
    reportNetworkFailure: jest.fn(),
  };
  const { result } = await renderHook(() => useQuickPathStream(quick));
  const send = () => result.current.runQuickPathIfEligible({
    ctx: quick as unknown as QuickPathSendContext, turn: { text: "again", message: "again" },
    hasAttachments: false, projectIdForTurn: null,
  });
  await act(async () => { expect(await send()).toBe("answered"); });
  const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
  expect(body).not.toHaveProperty("message");
  expect(body).not.toHaveProperty("chatId");
  expect(body.temporary).toEqual({
    message: "again", history: prior.slice(-12).map(({ role, text }) => ({ role, content: text })),
  });
  expect(quick.setQuickTurns).toHaveBeenLastCalledWith([...prior, ...appended]);
  expect(quick.bindQuickChat).not.toHaveBeenCalled();
  expect(quick.patchChatMeta).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce({ ok: false, status: 400 } as Response);
  await act(async () => { await expect(send()).rejects.toThrow("Temporary chat is unavailable"); });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(quick.setQuickTurns).toHaveBeenLastCalledWith(prior);
});

it("rolls back an optimistic quick turn on 402 without offering a job", async () => {
  const { ctx } = retryContext(null);
  jest.spyOn(global, "fetch").mockResolvedValue({ ok: false, status: 402 } as Response);
  const setQuickTurns = jest.fn();
  const reportNetworkFailure = jest.fn();
  const { result } = await renderHook(() => useQuickPathStream({
    store: ctx.store, activeChatId: null, reportNetworkFailure,
  }));
  const quick = { ...ctx, quickTurns: [], setQuickTurns, activeChatId: null };
  await act(async () => {
    await expect(result.current.runQuickPathIfEligible({
      ctx: quick as unknown as QuickPathSendContext,
      turn: { text: "hi", message: "hi" },
      hasAttachments: false,
      projectIdForTurn: null,
      preserveOptimisticOnFallthrough: true,
    })).rejects.toThrow(paidActionMessage.billing);
  });
  expect(ctx.gate.refresh).toHaveBeenCalledTimes(1);
  expect(ctx.gate.refresh).toHaveBeenCalledWith("denied");
  expect(setQuickTurns).toHaveBeenLastCalledWith([]);
  expect(result.current.quickStreaming).toBe(false);
  expect(reportNetworkFailure).not.toHaveBeenCalled();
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
