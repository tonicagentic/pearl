import type { SessionStore } from "eve/client";
import {
  abandonPrewarm,
  claimPrewarm,
  hasUnusedPrewarm,
  pendingPrewarm,
  prewarmOnIntent,
  protectPrewarm,
} from "../src/chat/intent-prewarm";
import { isJobListItem, isAssistantFooterVisible } from "../src/chat/chat-presentation";
import { historyPendingImport, overlayHistory } from "../src/message-projection";
import { applyAttachmentHolds, visibleMessages } from "../src/send-feedback";
import {
  DEFAULT_MODEL_KEY, getModelSelection, getThinkingLevel, modelClientContext, restoreModelSelection, restoreThinkingLevel, setModelSelection, setThinkingLevel,
} from "../src/model-selection";

function writer() {
  const snapshot = {
    status: "idle", messages: [] as SessionStore["snapshot"]["messages"], events: [],
    session: undefined as SessionStore["snapshot"]["session"],
  };
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const prewarm = jest.fn(() => promise);
  const newSession = jest.fn(() => { snapshot.session = undefined; });
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const publish = () => listeners.forEach((listener) => listener());
  const store = { snapshot, prewarm, newSession, subscribe } as unknown as SessionStore;
  const retire = jest.fn(async () => {});
  return { store, snapshot, resolve, reject, prewarm, newSession, retire, publish };
}

const cursor = { sessionId: "warm", streamIndex: 0, inbox: "opaque" };

const failed = { role: "user", metadata: { optimistic: true, status: "failed" } } as const;

it("leaves just one preview after a retry and never drops persisted failures", () => {
  const saved = { role: "user", metadata: { status: "failed" } };
  const retry = { role: "user", metadata: { optimistic: true, status: "submitted" } };
  expect(visibleMessages([saved, failed, failed, retry] as never)).toEqual([saved, retry]);
});

it.each([true, false])("waits for preparation before retiring a busy writer (allowed=%s)", async (allowed) => {
  const { store, snapshot, resolve, publish, retire } = writer();
  prewarmOnIntent(store, retire);
  snapshot.status = "busy";
  abandonPrewarm(store);
  snapshot.session = cursor;
  resolve();
  await pendingPrewarm(store);
  expect(retire).not.toHaveBeenCalled();
  if (allowed) claimPrewarm(store);
  else snapshot.messages = [failed] as never;
  snapshot.status = "idle";
  publish();
  await Promise.resolve();
  expect(retire).toHaveBeenCalledTimes(allowed ? 0 : 1);
  expect(snapshot.session).toBe(allowed ? cursor : undefined);
  expect(hasUnusedPrewarm(store)).toBe(false);
});

it("shares one native prewarm with a send, including a switch before creation finishes", async () => {
  const { store, snapshot, resolve, prewarm, newSession, retire } = writer();
  prewarmOnIntent(store, retire);
  prewarmOnIntent(store, retire);
  expect(prewarm).toHaveBeenCalledTimes(1);
  abandonPrewarm(store);
  const ready = claimPrewarm(store);
  snapshot.session = cursor;
  resolve();
  await ready;
  expect(snapshot.session).toBe(cursor);
  expect(newSession).not.toHaveBeenCalled();
  expect(retire).not.toHaveBeenCalled();
});

it("retires an unused prewarm once, even if creation finishes after navigation", async () => {
  const { store, snapshot, resolve, newSession, retire } = writer();
  prewarmOnIntent(store, retire);
  abandonPrewarm(store);
  abandonPrewarm(store);
  snapshot.session = cursor;
  resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(newSession).toHaveBeenCalledTimes(1);
  expect(retire).toHaveBeenCalledTimes(1);
  expect(retire).toHaveBeenCalledWith(cursor);
});

it("does not retire restored writers or prewarm a busy writer", async () => {
  const { store, snapshot, resolve, prewarm, newSession, retire } = writer();
  snapshot.status = "busy";
  prewarmOnIntent(store, retire);
  expect(prewarm).not.toHaveBeenCalled();
  snapshot.status = "idle";
  snapshot.session = cursor;
  prewarmOnIntent(store, retire);
  resolve();
  abandonPrewarm(store);
  await Promise.resolve();
  expect(snapshot.session).toBe(cursor);
  expect(newSession).not.toHaveBeenCalled();
  expect(retire).not.toHaveBeenCalled();
});

it("falls through to a cold send on concurrent prewarm failure", async () => {
  const { store, reject, newSession, retire } = writer();
  prewarmOnIntent(store, retire);
  const ready = claimPrewarm(store);
  reject(new Error("unavailable"));
  await expect(ready).resolves.toBeUndefined();
  expect(hasUnusedPrewarm(store)).toBe(false);
  expect(newSession).not.toHaveBeenCalled();
});

it.each([true, false])("protects a prewarm through idle retry backoff (allowed=%s)", async (allowed) => {
  const { store, snapshot, resolve, newSession, retire } = writer();
  prewarmOnIntent(store, retire);
  const release = protectPrewarm(store);
  abandonPrewarm(store);
  snapshot.session = cursor;
  resolve();
  await pendingPrewarm(store);
  expect(snapshot.session).toBe(cursor);
  expect(newSession).not.toHaveBeenCalled();
  if (allowed) claimPrewarm(store);
  release();
  await Promise.resolve();
  expect(retire).toHaveBeenCalledTimes(allowed ? 0 : 1);
  expect(snapshot.session).toBe(allowed ? cursor : undefined);
});

it("never resets an in-flight cold send on prewarm failure", async () => {
  const { store, reject, newSession, retire } = writer();
  prewarmOnIntent(store, retire);
  const release = protectPrewarm(store);
  reject(new Error("unavailable"));
  await pendingPrewarm(store);
  release();
  expect(hasUnusedPrewarm(store)).toBe(false);
  expect(newSession).not.toHaveBeenCalled();
});

it("does not abandon the replacement when the unused prewarm changed under it", async () => {
  const { store, snapshot, resolve, newSession, retire } = writer();
  prewarmOnIntent(store, retire);
  snapshot.session = cursor;
  resolve();
  await pendingPrewarm(store);
  abandonPrewarm(store);
  snapshot.session = { ...cursor, sessionId: "replacement" };
  await Promise.resolve();
  expect(newSession).not.toHaveBeenCalled();
  expect(retire).not.toHaveBeenCalled();
  expect(hasUnusedPrewarm(store)).toBe(false);
});

it("keeps mixed history read-only and ahead of the new user row until each id imports", () => {
  const old = { id: "quick:c:0", role: "user", text: "old", jobHandoff: "ignored" } as const;
  const voice = { id: "live:c:0", role: "assistant", text: "live" } as const;
  const imported = { metadata: { historyId: voice.id } };
  const visible = visibleMessages([imported, imported] as never);
  expect(visible).toEqual([imported]);
  const pending = historyPendingImport([voice, old, old], visible);
  const current = [{ role: "user" as const, content: "new" }];
  const rows = overlayHistory(current, pending, 0);
  expect(rows).toHaveLength(2);
  expect(rows[0]?.metadata).toEqual({ custom: { historyId: old.id } });
  expect(rows[1]).toBe(current[0]);
  expect(overlayHistory(current, pending, 0)[0]?.createdAt).toBe(rows[0]?.createdAt);
  expect(overlayHistory(current, [], 0)).toBe(current);
  const preview = { role: "user" as const, content: "", attachments: [
    { type: "image", content: [{ type: "image", image: "https://example.test/photo" }] },
  ] } as never;
  const held = applyAttachmentHolds(rows, [
    { role: "user", metadata: { historyId: old.id } }, { role: "user" },
  ], [{ baseline: 0, preview }]);
  expect(held[0]?.attachments).toBeUndefined();
  expect(held[1]?.attachments).toHaveLength(1);
});

it("honors explicit delegation metadata, independent of runtime activity", () => {
  expect(isJobListItem({ mode: "durable" })).toBe(true);
  expect(isJobListItem({ mode: "quick" })).toBe(false);
  expect(isJobListItem({ isAutomation: true })).toBe(true);
  expect(isJobListItem({})).toBe(false);
  expect(isAssistantFooterVisible({ role: "assistant", statusType: "running" })).toBe(false);
  expect(isAssistantFooterVisible({ role: "assistant", statusType: "complete" })).toBe(true);
});

it("omits the unpicked default and forwards saved Auto, Auto and explicit Auto", async () => {
  expect(getModelSelection()).toBe(DEFAULT_MODEL_KEY);
  expect(modelClientContext()).not.toHaveProperty("eveModelSelection");
  await restoreModelSelection(async () => DEFAULT_MODEL_KEY);
  expect(modelClientContext().eveModelSelection).toBe(DEFAULT_MODEL_KEY);
  await setModelSelection("auto");
  expect(modelClientContext().eveModelSelection).toBe("auto");
  await setModelSelection(DEFAULT_MODEL_KEY);
  expect(modelClientContext().eveModelSelection).toBe(DEFAULT_MODEL_KEY);
});

it("forwards an explicit thinking level and omits it on Auto", async () => {
  expect(getThinkingLevel()).toBeUndefined();
  expect(modelClientContext()).not.toHaveProperty("eveThinkingLevel");
  await setThinkingLevel("high");
  expect(modelClientContext().eveThinkingLevel).toBe("high");
  await setThinkingLevel(undefined);
  expect(modelClientContext()).not.toHaveProperty("eveThinkingLevel");
  await restoreThinkingLevel(async () => "low");
  expect(getThinkingLevel()).toBe("low");
  await restoreThinkingLevel(async () => "extreme");
  expect(getThinkingLevel()).toBe("low");
  await setThinkingLevel(undefined);
});
