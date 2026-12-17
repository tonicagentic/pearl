import type { SessionStore } from "eve/client";
import { createReconnectController, isTransportError } from "../../lib/chat/session-reconnect";
import { formatEveClientError } from "../src/chat/eve-error";
import {
  bindSessionReconnect,
  disposeSessionReconnect,
  pauseSessionReconnect,
  reconnectSession,
  requestSessionReconnect,
} from "../src/chat/session-reconnect";

function fakeStore(status: string, hasSession: boolean) {
  let current = status;
  return {
    snapshot: {
      get status() {
        return current;
      },
      session: hasSession ? { sessionId: "s1" } : null,
      events: [] as const,
      messages: [] as const,
    },
    cancel: jest.fn(async () => {
      current = "idle";
    }),
    resume: jest.fn(async () => {
      current = "idle";
    }),
  };
}

describe("reconnectSession", () => {
  it("returns ok when there is no session", async () => {
    const store = fakeStore("idle", false);
    await expect(
      reconnectSession(store as never),
    ).resolves.toEqual({ ok: true });
    expect(store.resume).not.toHaveBeenCalled();
  });

  it("returns offline without calling resume", async () => {
    const store = fakeStore("busy", true);
    await expect(
      reconnectSession(store as never, { offline: true }),
    ).resolves.toEqual({ ok: false, error: "You're offline." });
    expect(store.resume).not.toHaveBeenCalled();
  });

  it("resumes a busy stream without cancelling the live turn", async () => {
    const store = fakeStore("busy", true);
    await expect(reconnectSession(store as never, { backoffMs: [] })).resolves.toEqual({
      ok: true,
    });
    expect(store.cancel).not.toHaveBeenCalled();
    expect(store.resume).toHaveBeenCalled();
  });

  it("leaves a turn alone when resume reports pending submissions", async () => {
    const store = fakeStore("busy", true);
    store.resume.mockRejectedValueOnce(new Error("eve session has pending submissions."));
    await expect(reconnectSession(store as never, { backoffMs: [] })).resolves.toEqual({
      ok: true,
    });
    expect(store.cancel).not.toHaveBeenCalled();
  });
});

describe("shared catch-up controller", () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  it("keeps retrying the first failure at capped intervals, then handles another immediate drop", async () => {
    const times: number[] = [];
    const resume = jest.fn(async () => {
      times.push(Date.now());
      if (times.length < 11 || times.length === 12) throw new TypeError("Network request failed");
    });
    const onSuccess = jest.fn();
    const controller = createReconnectController({ resume, eligible: () => true, onSuccess });
    const first = controller.request();
    expect(controller.request()).toBe(first);
    await jest.runAllTimersAsync();
    await expect(first).resolves.toBe(true);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    const second = controller.request();
    await jest.runAllTimersAsync();
    await expect(second).resolves.toBe(true);
    expect(onSuccess).toHaveBeenCalledTimes(2);
    expect(times).toHaveLength(13);
    for (const index of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12]) {
      const limit = index === 12 ? 250 : Math.min(250 * 2 ** (index - 1), 10_000);
      const delay = times[index]! - times[index - 1]!;
      expect(delay).toBeGreaterThanOrEqual(limit * 0.75);
      expect(delay).toBeLessThanOrEqual(limit);
    }
  });

  it("shares attach, delivery and push, without treating a pending send as a successful read", async () => {
    const fake = fakeStore("busy", true);
    const store = fake as unknown as SessionStore;
    fake.resume.mockRejectedValueOnce(new Error("eve session has pending submissions."));
    const onSuccess = jest.fn();
    const owner = bindSessionReconnect(store, {
      eligible: () => true, observe: jest.fn(), onSuccess, onTerminal: jest.fn(),
    });
    const attach = owner.request();
    const delivery = reconnectSession(store);
    expect(requestSessionReconnect(store)).toBe(attach);
    await jest.advanceTimersByTimeAsync(100);
    expect(onSuccess).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(150);
    await expect(delivery).resolves.toEqual({ ok: true });
    expect(fake.cancel).not.toHaveBeenCalled();
    expect(fake.resume).toHaveBeenCalledTimes(2);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it("ignores old handles, cancels offline timers and never reattaches an evicted writer", async () => {
    const fake = fakeStore("idle", true);
    const store = fake as unknown as SessionStore;
    const onSuccess = jest.fn();
    let resolve!: () => void;
    fake.resume.mockImplementationOnce(() => new Promise<void>((done) => { resolve = done; }));
    bindSessionReconnect(store, {
      eligible: () => true, observe: jest.fn(), onSuccess, onTerminal: jest.fn(),
    });
    const original = requestSessionReconnect(store);
    fake.snapshot.session = { sessionId: "new" };
    fake.resume.mockRejectedValueOnce(new Error("Failed to fetch"));
    const retrying = requestSessionReconnect(store);
    resolve();
    await jest.advanceTimersByTimeAsync(0);
    await expect(original).resolves.toBe(false);
    pauseSessionReconnect(store);
    await expect(retrying).resolves.toBe(false);
    await jest.runAllTimersAsync();
    expect(fake.resume).toHaveBeenCalledTimes(2);
    expect(onSuccess).not.toHaveBeenCalled();
    await expect(requestSessionReconnect(store)).resolves.toBe(true);
    disposeSessionReconnect(store);
    await expect(reconnectSession(store)).resolves.toMatchObject({ ok: false });
    expect(fake.resume).toHaveBeenCalledTimes(3);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it("stops on a real failure or lost eligibility and ignores late completions", async () => {
    const terminal = Object.assign(new Error("session expired"), { code: "session_expired" });
    const resume = jest.fn(async () => {}).mockRejectedValueOnce(terminal)
      .mockRejectedValueOnce(new Error("socket hang up"));
    const onSuccess = jest.fn();
    const onTerminal = jest.fn();
    let eligible = true;
    const controller = createReconnectController({ resume, eligible: () => eligible, onSuccess, onTerminal });
    await expect(controller.request()).resolves.toBe(false);
    expect(onTerminal).toHaveBeenCalledWith(terminal);
    const next = controller.request();
    await jest.advanceTimersByTimeAsync(0);
    eligible = false;
    await jest.runAllTimersAsync();
    await expect(next).resolves.toBe(false);
    expect(resume).toHaveBeenCalledTimes(2);
    eligible = true;
    const last = controller.request();
    controller.dispose();
    await expect(last).resolves.toBe(false);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onTerminal).toHaveBeenCalledTimes(1);
  });
});

describe("transport notices", () => {
  it.each([
    new Error("Session stream disconnected."), new TypeError("Load failed"),
    new TypeError("Network request failed"), { code: "UND_ERR_SOCKET" },
    { status: 503 }, { code: "session_not_ready" },
  ])("keeps transport quiet without hiding save failures: %p", (storeError) => {
    expect(isTransportError(storeError)).toBe(true);
    expect(formatEveClientError({ storeError })).toBeNull();
    expect(formatEveClientError({ storeError, persistenceError: "Save failed" })).toBe("Save failed");
  });

  it.each([
    { name: "MODEL_CALL_FAILED", message: "Failed to fetch" },
    { code: "TURN_FAILED", message: "Timed out" },
    { status: 402, message: "Check billing" },
    { status: 403, message: "Not authorized" },
    { code: "session_stranded", message: "Session unavailable" },
    { message: "Couldn’t confirm delivery." },
  ])("preserves non-transport failures: %p", (storeError) => {
    expect(isTransportError(storeError)).toBe(false);
    expect(formatEveClientError({ storeError, connectionError: "Network request failed" }))
      .toBe(storeError.message);
  });
});
