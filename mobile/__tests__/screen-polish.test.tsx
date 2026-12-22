import { act, renderHook } from "@testing-library/react-native";

import { financeHref } from "@/components/finances/finance-navigation";
import { historyEmptyLabel } from "@/components/history/chat-history-types";
import { useChatSearch } from "@/components/history/use-chat-search";
import { formatLibraryListDate, libraryEmptyCopy } from "@/components/library/library-format";
import { useWorkspaceTaskResolution } from "@/components/tasks/use-workspace-task-resolution";
import { searchChats, type ChatSearchHit } from "@/src/chats-client";
import { setIssueResolvedRequest, type IssueDto } from "@/src/issues-client";
import { isRetryableMutationError } from "@/src/offline-mutation-queue";
import {
  responsibilityDetailHref,
  responsibilityListHref,
  responsibilityTaskHref,
} from "@/src/responsibilities-hrefs";

const mockQueue = jest.fn();
jest.mock("expo-router", () => ({}));
jest.mock("@/src/chats-client", () => ({ searchChats: jest.fn() }));
jest.mock("@/src/issues-client", () => ({ setIssueResolvedRequest: jest.fn() }));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: false }) }));
jest.mock("@/src/offline-mutation-queue", () => ({
  useOfflineSyncStatus: () => ({ enqueueMutation: mockQueue }),
  isTempId: () => false,
  isRetryableMutationError: jest.fn(() => false),
}));
jest.mock("@/src/query-client", () => ({ queryKeys: { task: (id: string) => ["task", id] } }));
jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ setQueryData: jest.fn(), invalidateQueries: jest.fn() }),
}));

test("finance links use canonical routes and preserve filters", () => {
  for (const page of ["spend", "accounts", "bills", "reconcile", "transactions"]) {
    expect(financeHref(`/finances/${page}`)).toBe(`/finances/${page}`);
  }
  expect(financeHref("/finances/group?month=9&groupName=A%26B", "x/y"))
    .toBe("/finances/group?month=9&groupName=A%26B&accountId=x%2Fy");
  expect(financeHref("/finances/categories/food?month=9", "a"))
    .toBe("/finances/categories/food?month=9&accountId=a");
  expect(financeHref("/finances/transactions", "a&b"))
    .toBe("/finances/transactions?accountId=a%26b");
});

test("responsibility links use canonical tab-owned routes", () => {
  expect(responsibilityListHref("more")).toBe("/responsibilities");
  expect(responsibilityDetailHref("more", "area 1")).toBe(
    "/responsibilities/area%201",
  );
  expect(responsibilityTaskHref("drawer", "task 1")).toBe(
    "/tasks/task%201",
  );
});

test("empty, offline, and filtered states do not imply missing accounts or content", () => {
  const state = {
    signedIn: true, chatsReady: true, chatsLoading: false, offline: false,
    search: { active: false, loading: false, error: null, hits: null },
  };
  expect(historyEmptyLabel(state)).toBe("No chats yet");
  expect(historyEmptyLabel({ ...state, chatsReady: false, chatsError: "failed" })).toBe("Couldn’t load history");
  expect(historyEmptyLabel({ ...state, offline: true, search: { ...state.search, active: true } }))
    .toBe("No matches in saved chats");
  expect(libraryEmptyCopy({
    filter: "quotes", scopeFilter: "all", hasQuotes: true, hasItems: false, hasNotes: false, searching: true,
  })).toBe("No matching items.");
  expect(formatLibraryListDate("2026-03-14T23:55:00", new Date("2026-03-15T00:01:00"))).toBe("Yesterday");
});

test("search ignores late results and reports a failed search separately", async () => {
  jest.useFakeTimers();
  try {
    let finish!: (hits: ChatSearchHit[]) => void;
    jest.mocked(searchChats)
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockRejectedValueOnce(new Error("offline"));
    const { result, rerender } = await renderHook(
      (query: string) => useChatSearch(query, 200), { initialProps: "old" },
    );
    await act(async () => { jest.advanceTimersByTime(200); });
    await rerender("new");
    expect(result.current.loading).toBe(true);
    await act(async () => { jest.advanceTimersByTime(200); });
    await act(async () => { finish([]); });
    expect(result.current).toEqual({ hits: [], failed: true, loading: false });
  } finally {
    jest.useRealTimers();
  }
});

test("reopening a task during completion keeps the latest intent visible", async () => {
  const task = {
    id: "task", title: "Read", status: "open", state: "active", resolvedAt: null,
  } as IssueDto;
  const done: IssueDto = { ...task, status: "resolved", state: "resolved" };
  const patch = jest.fn();
  const error = jest.fn();
  let finish!: (updated: IssueDto) => void;
  const write = jest.mocked(setIssueResolvedRequest)
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce(task);
  const { result } = await renderHook(() => useWorkspaceTaskResolution(patch, error));
  await act(async () => {
    result.current(task, true);
    result.current(done, false);
  });
  expect(write).toHaveBeenCalledTimes(1);
  expect(patch).toHaveBeenLastCalledWith(task);
  await act(async () => { finish(done); });
  expect(write.mock.calls).toEqual([["task", true], ["task", false]]);
  expect(patch.mock.calls.map(([row]) => row.status)).toEqual(["resolved", "open", "open"]);
});

test("an undo behind a failed completion follows it into the outbox", async () => {
  const task = { id: "task", title: "Read", status: "open", state: "active" } as IssueDto;
  const write = jest.mocked(setIssueResolvedRequest).mockClear().mockRejectedValueOnce(new Error("offline"));
  jest.mocked(isRetryableMutationError).mockReturnValueOnce(true);
  const patch = jest.fn();
  const { result } = await renderHook(() => useWorkspaceTaskResolution(patch, jest.fn()));
  await act(async () => {
    result.current(task, true);
    result.current({ ...task, status: "resolved" }, false);
  });
  expect(write).toHaveBeenCalledTimes(1);
  expect(mockQueue.mock.calls.map(([op]) => op.resolved)).toEqual([true, false]);
  expect(patch).toHaveBeenLastCalledWith(expect.objectContaining({ status: "open" }));
});
