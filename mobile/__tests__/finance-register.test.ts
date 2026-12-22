import { QueryClient } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react-native";
import { patchFinanceRegisters, useFinanceRegister } from "@/src/offline/finance-query";

let mockStamp = "scope:1/queued";
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: false }) }));
jest.mock("@/src/offline/store", () => ({ subscribeLocal: () => () => {} }));
jest.mock("@/src/offline/finance", () => ({
  financeStamp: () => mockStamp,
  financeReady: () => true,
  localTransactions: () => ({ items: [], nextCursor: null }),
}));

test("confirmed edits remove rows from mismatched pages without resetting the loaded cursor", () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const row = { id: "meal", date: "2026-02-02", memo: "Coffee", amount: -2, type: "expense", category: null };
  const updated = { ...row, category: { id: "cafe", name: "Cafe", groupKind: "lifestyle" } };
  const filtered = ["finances-transactions", "inboxOnly=1&limit=50"];
  const all = ["finances-transactions", "limit=5"];
  const page = { items: [row], nextCursor: "next" };
  const initial = { pages: [{ items: [], nextCursor: "middle" }, page], pageParams: [null, "middle"] };
  client.setQueryData(filtered, initial);
  client.setQueryData(all, page);
  patchFinanceRegisters(client, updated);
  expect(client.getQueryData(all)).toEqual({ ...page, items: [updated] });
  expect(client.getQueryData(filtered)).toEqual({ ...initial, pages: [initial.pages[0], { ...page, items: [] }] });
});

test("the register keeps its local projection until the post-replay refresh succeeds", async () => {
  const refetch = jest.fn().mockResolvedValue({});
  const view = await renderHook((time: number) => useFinanceRegister("inboxOnly=1", {
    dataUpdatedAt: time, refetch,
  }), { initialProps: 10 });
  expect(view.result.current?.items).toEqual([]);
  mockStamp = "scope:2/";
  await view.rerender(10);
  expect(refetch).toHaveBeenCalledTimes(1);
  expect(view.result.current?.items).toEqual([]);
  await view.rerender(11);
  expect(view.result.current).toBeUndefined();
});
