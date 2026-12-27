import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { AppState, Platform, type AppStateStatus } from "react-native";
import { HttpError } from "@/src/http";
import { OfflineMutationProvider, useOfflineSyncStatus } from "@/src/offline-mutation-queue";
import { useBankProgress } from "@/src/use-bank-progress";
import type { BankFeed } from "@/src/finances-client";

const mockPatch = jest.fn();
const mockAccounts = jest.fn();
const mockCatchUp = jest.fn();
const mockNetwork = { offline: true, reportNetworkFailure: jest.fn(), reportNetworkSuccess: jest.fn() };
jest.mock("@/src/posthog", () => ({ captureMobileEvent: jest.fn(), captureMobileException: jest.fn() }));
jest.mock("expo-router", () => ({ useFocusEffect: jest.requireActual("react").useEffect }));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => mockNetwork }));
jest.mock("@/src/finances-client", () => ({
  fetchFinanceAccounts: () => mockAccounts(),
  syncFinancePlaidItem: (...args: unknown[]) => mockCatchUp(...args),
  patchFinanceTransaction: (...args: unknown[]) => mockPatch(...args),
}));

const feed = {
  id: "sample", status: "awaiting_bank", institutionName: "Sample", accountCount: 1,
  updatedAt: "2026-01-02T12:00:00Z", lastRefreshedAt: "2026-01-02T12:00:00Z",
  lastSuccessfulUpdate: null, lastSyncedAt: null,
};
const initialState = AppState.currentState;
const report = ["finances", 2026, 1];
function cache(initialFeeds: BankFeed[] = [feed]) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
  client.setQueryData(report, "last good data");
  client.setQueryData(["finances-accounts"], { feeds: initialFeeds });
  return client;
}

afterEach(() => {
  AppState.currentState = initialState;
  jest.useRealTimers();
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test("separate bank check, cursor commit, visible data and deferred classification with a synthetic clock", async () => {
  jest.useFakeTimers({ now: Date.parse(feed.lastRefreshedAt) });
  AppState.currentState = "active";
  const client = cache();
  const start = Date.now();
  const timeline: [string, number][] = [];
  let current: BankFeed = feed;
  const stamp = (stage: string) => timeline.push([stage, Date.now() - start]);
  setTimeout(() => stamp("bank checked"), 4_000);
  setTimeout(() => {
    stamp("cursor committed");
    current = { ...feed, status: "active", lastSuccessfulUpdate: "2026-01-02T12:00:04Z",
      lastSyncedAt: "2026-01-02T12:00:06Z" };
  }, 6_000);
  setTimeout(() => stamp("classification"), 12_000);
  mockAccounts.mockImplementation(async () => ({ feeds: [current] }));
  const hook = await renderHook(() => useBankProgress([current], false), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await act(async () => jest.advanceTimersByTimeAsync(3_000));
  expect(client.getQueryState(report)?.isInvalidated).toBe(false);
  await act(async () => jest.advanceTimersByTimeAsync(5_000));
  expect(client.getQueryState(report)?.isInvalidated).toBe(true);
  stamp("visible query invalidated");
  client.setQueryData(report, "unclassified");
  await hook.rerender({});
  await act(async () => jest.advanceTimersByTimeAsync(8_000));
  expect(client.getQueryState(report)?.isInvalidated).toBe(true);
  expect(mockCatchUp).not.toHaveBeenCalled();
  expect(timeline).toEqual([["bank checked", 4000], ["cursor committed", 6000],
    ["visible query invalidated", 8000], ["classification", 12000]]);
  await hook.unmount();
});

test("late webhook catch-up is foreground only, bounded, and never requests another bank refresh", async () => {
  jest.useFakeTimers({ now: Date.parse(feed.lastRefreshedAt) });
  AppState.currentState = "background";
  mockAccounts.mockResolvedValue({ feeds: [feed] });
  const client = cache();
  const hook = await renderHook(({ offline }: { offline: boolean }) => useBankProgress([feed], offline), {
    initialProps: { offline: false },
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await act(async () => jest.advanceTimersByTimeAsync(90_000));
  expect(mockAccounts).not.toHaveBeenCalled();
  await hook.rerender({ offline: true });
  AppState.currentState = "active";
  await hook.rerender({ offline: false });
  await act(async () => jest.advanceTimersByTimeAsync(70_000));
  expect(mockAccounts).toHaveBeenCalledTimes(5);
  await act(async () => jest.advanceTimersByTimeAsync(900_000));
  expect(mockAccounts).toHaveBeenCalledTimes(9);
  expect(mockCatchUp.mock.calls).toEqual([["sample", false], ["sample", false]]);
  await hook.unmount();
});

test("an abandoned import gets one cursor-only recovery after the five-minute lease", async () => {
  jest.useFakeTimers({ now: Date.parse(feed.updatedAt) });
  AppState.currentState = "active";
  const importing = { ...feed, status: "importing" };
  mockAccounts.mockResolvedValue({ feeds: [importing] });
  const client = cache([importing]);
  const start = Date.now();
  const attempts: number[] = [];
  mockCatchUp.mockImplementation(async () => { attempts.push(Date.now() - start); });
  const hook = await renderHook(() => useBankProgress([importing], false), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await act(async () => jest.advanceTimersByTimeAsync(300_000));
  expect(mockAccounts).toHaveBeenCalledTimes(5);
  await act(async () => jest.advanceTimersByTimeAsync(300_000));
  expect(attempts).toEqual([301_000]);
  expect(mockCatchUp.mock.calls).toEqual([["sample", false]]);
  expect(mockAccounts).toHaveBeenCalledTimes(6);
  expect(client.getQueryState(report)?.isInvalidated).toBe(true);
  await hook.unmount();
});

test("the foreground read skips completed or login-required banks and waits out a new lease", async () => {
  jest.useFakeTimers({ now: Date.parse(feed.updatedAt) });
  AppState.currentState = "active";
  let stateListener: (status: AppStateStatus) => void = () => {};
  jest.spyOn(AppState, "addEventListener").mockImplementation((_event, listener) => {
    stateListener = listener as (status: AppStateStatus) => void;
    return { remove: jest.fn() };
  });
  const importers = ["sample", "completed", "new-owner"].map(id => ({ ...feed, id, status: "importing" }));
  mockAccounts.mockResolvedValue({ feeds: importers });
  const client = cache(importers);
  const hook = await renderHook(() => useBankProgress(importers, false), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await act(async () => jest.advanceTimersByTimeAsync(70_000));
  AppState.currentState = "background";
  stateListener("background");
  mockAccounts.mockResolvedValue({ feeds: [
    { ...importers[0], status: "login_required" },
    { ...importers[1], status: "active", lastSyncedAt: feed.updatedAt, lastSuccessfulUpdate: feed.updatedAt },
    { ...importers[2], updatedAt: new Date(Date.parse(feed.updatedAt) + 360_000).toISOString() },
  ] });
  await act(async () => jest.advanceTimersByTimeAsync(300_000));
  expect(mockAccounts).toHaveBeenCalledTimes(5);
  AppState.currentState = "active";
  stateListener("active");
  await act(async () => jest.advanceTimersByTimeAsync(120_000));
  expect(mockAccounts).toHaveBeenCalledTimes(6);
  expect(mockCatchUp).not.toHaveBeenCalled();
  expect(client.getQueryState(report)?.isInvalidated).toBe(true);
  await act(async () => jest.advanceTimersByTimeAsync(200_000));
  expect(mockCatchUp.mock.calls).toEqual([["new-owner", false]]);
  await hook.unmount();
});

test("an unavailable lease check backs off before retrying and preserves cached data", async () => {
  jest.useFakeTimers({ now: Date.parse(feed.updatedAt) });
  AppState.currentState = "active";
  const importing = { ...feed, status: "importing" };
  mockAccounts.mockResolvedValue({ feeds: [importing] });
  const client = cache([importing]);
  const hook = await renderHook(() => useBankProgress([importing], false), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await act(async () => jest.advanceTimersByTimeAsync(300_000));
  mockAccounts.mockRejectedValueOnce(new Error("Temporary network failure"));
  await act(async () => jest.advanceTimersByTimeAsync(30_000));
  expect(mockAccounts).toHaveBeenCalledTimes(6);
  expect(mockCatchUp).not.toHaveBeenCalled();
  expect(client.getQueryData(report)).toBe("last good data");
  await act(async () => jest.advanceTimersByTimeAsync(60_000));
  expect(mockAccounts).toHaveBeenCalledTimes(7);
  expect(mockCatchUp.mock.calls).toEqual([["sample", false]]);
  await hook.unmount();
});

test("legacy manual edits merge, retry transient failures, and retain a permanent review conflict", async () => {
  // Exercise the in-memory fallback; native offline saves require an unlocked database.
  jest.replaceProperty(Platform, "OS", "web");
  const client = cache();
  mockNetwork.offline = true;
  const hook = await renderHook(useOfflineSyncStatus, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <OfflineMutationProvider accountKey="sample">{children}</OfflineMutationProvider>
      </QueryClientProvider>
    ),
  });
  await act(async () => {
    for (const payload of [{ categoryId: "food" }, { why: "Dinner" }]) {
      hook.result.current.enqueueMutation({ kind: "finance-txn:patch", id: "cafe", payload });
    }
  });
  expect(hook.result.current.pendingCount).toBe(1);
  expect(mockPatch).not.toHaveBeenCalled();
  mockPatch.mockRejectedValueOnce(new HttpError("Retry", 503, null))
    .mockRejectedValueOnce(new HttpError("Bank entry changed", 409, null));
  mockNetwork.offline = false;
  await hook.rerender({});
  await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
  expect(hook.result.current.pendingCount).toBe(1);
  await act(async () => hook.result.current.flushNow());
  expect(mockPatch).toHaveBeenCalledWith("cafe", { categoryId: "food", why: "Dinner" });
  expect(hook.result.current.pendingCount).toBe(0);
  expect(hook.result.current.lastSyncError).toBe("Bank entry changed");
  expect(hook.result.current.failures[0].op).toEqual({ kind: "finance-txn:patch", id: "cafe",
    payload: { categoryId: "food", why: "Dinner" } });
  expect(client.getQueryState(report)?.isInvalidated).toBe(true);
  await hook.unmount();
});
