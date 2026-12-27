import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { useState } from "react";
import { Alert, Platform } from "react-native";

import { RecentTransactionsCard } from "@/components/finances/finances-overview-cards";
import { FinancesTransactionList, type FinancesTxnListFilters } from "@/components/finances/finances-transaction-list";
import { TransactionDetailSheet } from "@/components/finances/transaction-detail-sheet";
import { ManualTransaction } from "@/components/finances/manual-transaction";
import type { FinanceAccount, FinancesTransaction } from "@/src/finances-client";
import { HttpError } from "@/src/http";

const mockRegister = jest.fn();
const mockEdit = jest.fn();
const mockReview = jest.fn();
let mockOffline = false;
let mockReady = false;
jest.mock("@/components/ui/platform-sheet", () => jest.requireActual("./helpers/platform-sheet"));
jest.mock("expo-router", () => ({}));
jest.mock("@expo/ui/community/datetime-picker", () => ({
  DateTimePicker: ({ onValueChange, testID }: { onValueChange: (event: unknown, date: Date) => void; testID: string }) => {
    const ReactNative = jest.requireActual<typeof import("react-native")>("react-native");
    const ReactLocal = jest.requireActual<typeof import("react")>("react");
    return ReactLocal.createElement(ReactNative.Pressable, {
      testID, onPress: () => onValueChange({}, new Date(2026, 11, 25, 12)),
    });
  },
}));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  SafeAreaView: jest.requireActual<typeof import("react-native")>("react-native").View,
}));
jest.mock("uniwind", () => ({ useCSSVariable: () => "#111111" }));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: mockOffline }) }));
jest.mock("@/src/offline/store", () => ({ subscribeLocal: () => () => {} }));
jest.mock("@/src/offline/finance", () => ({
  financeReady: () => mockReady,
  financeStamp: () => "scope:1/",
  localFinanceQuery: () => undefined,
  localTransactions: () => undefined,
}));
jest.mock("@/src/http", () => ({
  HttpError: class extends Error {
    constructor(message: string, status: number, body: unknown) {
      super(message);
      Object.assign(this, { status, body });
    }
  },
}));
jest.mock("@/src/query-client", () => ({
  queryKeys: {
    financesAccounts: ["finances-accounts"],
    financesCategories: ["finances-categories"],
    financesMerchants: ["finances-merchants"],
    financesBills: ["finances-bills"],
    financesTransactions: (params: string) => ["finances-transactions", params],
  },
  showQueryErrorBanner: (offline: boolean, error: unknown) => !offline && Boolean(error),
  queryErrorMessage: (error: Error) => error.message,
}));
jest.mock("@/src/finances-client", () => ({
  fetchFinancesTransactions: (params: URLSearchParams) => mockRegister(params),
  fetchFinanceAccounts: async () => ({ accounts: [
    { id: "card", name: "Travel card", type: "credit", balanceLabel: "$500" },
    { id: "bank", name: "Savings", type: "bank", institutionName: "Example CU" },
  ] }),
  fetchFinanceCategories: async () => ({ groups: [{ name: "Daily", categories: [
    { id: "cafe", name: "Coffee shops", code: "056", slug: "cafe" },
    { id: "transfers", name: "Transfers", slug: "transfers" },
  ] }] }),
  fetchFinanceMerchants: async () => ({ merchants: [
    { id: "other", name: "Other store" }, { id: "jo", name: "Joe’s coffee", domain: "coffee.example" },
  ] }),
  fetchFinanceBills: async () => ({ bills: [] }),
  patchFinanceTransaction: (...args: unknown[]) => mockEdit(...args),
  reviewFinanceTransaction: (...args: unknown[]) => mockReview(...args),
}));

const row: FinancesTransaction = {
  id: "coffee", date: "2026-03-08T00:00:00Z", memo: "COFFEE #117", amount: -5, amountLabel: "-$5.00",
  merchant: { id: "jo", name: "Joe’s coffee" }, type: "expense", status: "inbox", revision: "seen",
  category: null, account: { id: "card", name: "Travel card", type: "credit" },
};

function Register({ initial }: { initial: FinancesTxnListFilters }) {
  const [filters, setFilters] = useState(initial);
  return <FinancesTransactionList filters={filters} onFiltersChange={setFilters} />;
}

function provider() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockOffline = false;
  mockReady = false;
  mockRegister.mockImplementation(async (params: URLSearchParams) => ({
    items: params.has("cursor") ? [{ ...row, id: "second", memo: "Second page", merchant: null }] : [row],
    nextCursor: params.has("cursor") ? null : "second-page",
  }));
});

test("search, removable chips, one-tap uncategorized and register pagination survive closing detail", async () => {
  const client = provider();
  await render(<QueryClientProvider client={client}><Register initial={{ accountId: "card" }} /></QueryClientProvider>);
  await screen.findByRole("button", { name: "Remove Travel card filter" });
  await fireEvent.press(screen.getByRole("button", { name: "Uncategorized" }));
  await fireEvent.changeText(screen.getByLabelText("Search transactions"), " coffee ");
  await waitFor(() => expect(mockRegister.mock.lastCall?.[0].toString()).toContain("inboxOnly=1&q=coffee&limit=50"));
  await fireEvent.press(await screen.findByRole("button", { name: "Load more" }));
  await screen.findByText("Second page");
  const list = screen.getByTestId("transactions-register");
  const requests = mockRegister.mock.calls.length;
  await fireEvent.press(screen.getByRole("button", { name: "Second page, -$5.00" }));
  await fireEvent.press(screen.getByRole("button", { name: "Close" }));
  expect(screen.getByTestId("transactions-register")).toBe(list);
  expect(screen.getByLabelText("Search transactions")).toHaveDisplayValue(" coffee ");
  expect(screen.getByRole("button", { name: "Uncategorized", selected: true })).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Remove Uncategorized filter" })).toBeNull();
  expect(screen.getByText("Second page")).toBeOnTheScreen();
  expect(mockRegister).toHaveBeenCalledTimes(requests);
  await fireEvent.changeText(screen.getByLabelText("Search transactions"), "");
  await waitFor(() => expect(screen.queryByText("Second page")).toBeNull());
  await fireEvent.press(screen.getByRole("button", { name: "Remove Travel card filter" }));
  await fireEvent.press(screen.getByRole("button", { name: "Uncategorized" }));
  await waitFor(() => expect(mockRegister.mock.lastCall?.[0].toString()).toBe("limit=50"));
});

test("date preset replaces month drilldown; native custom single day applies an exclusive end", async () => {
  await render(<QueryClientProvider client={provider()}>
    <Register initial={{ year: "2026", month: "2" }} />
  </QueryClientProvider>);
  expect(screen.getByText("February 2026")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: /^Dates, / }));
  await fireEvent.press(screen.getByRole("button", { name: "Last month" }));
  await waitFor(() => expect(mockRegister.mock.lastCall?.[0].toString()).toMatch(/^from=\d{4}-\d{2}-01&to=\d{4}-\d{2}-01&limit=50$/));
  await fireEvent.press(screen.getByRole("button", { name: /^Dates, / }));
  await fireEvent.press(screen.getByRole("button", { name: "Custom range" }));
  await fireEvent.press(screen.getByRole("button", { name: "Start date" }));
  await fireEvent.press(screen.getByTestId("transaction-start-date"));
  await fireEvent.press(screen.getByRole("button", { name: "End date" }));
  await fireEvent.press(screen.getByTestId("transaction-end-date"));
  await fireEvent.press(screen.getByRole("button", { name: "Apply date range" }));
  await waitFor(() => expect(mockRegister.mock.lastCall?.[0].toString()).toBe("from=2026-12-25&to=2026-12-26&limit=50"));
  await fireEvent.press(screen.getByRole("button", { name: /^Dates, Dec 25/ }));
  await fireEvent.press(screen.getByRole("button", { name: "All dates" }));
  await waitFor(() => expect(mockRegister.mock.lastCall?.[0].toString()).toBe("limit=50"));
});

test("the Android date dialog closes after selection and applies the same inclusive range", async () => {
  const platform = jest.replaceProperty(Platform, "OS", "android");
  try {
    await render(<QueryClientProvider client={provider()}>
      <Register initial={{ from: "2026-12-24", to: "2026-12-25" }} />
    </QueryClientProvider>);
    await fireEvent.press(screen.getByRole("button", { name: /^Dates, / }));
    await fireEvent.press(screen.getByRole("button", { name: "Custom range" }));
    await fireEvent.press(screen.getByRole("button", { name: "Start date" }));
    await fireEvent.press(screen.getByTestId("transaction-start-date"));
    expect(screen.queryByTestId("transaction-start-date")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Apply date range" }));
    await waitFor(() => expect(mockRegister.mock.lastCall?.[0].toString()).toBe("from=2026-12-25&to=2026-12-26&limit=50"));
  } finally {
    platform.restore();
  }
});

test("recent row opens its own sheet; See all remains a separate action", async () => {
  const onSeeAll = jest.fn();
  await render(<QueryClientProvider client={provider()}>
    <RecentTransactionsCard transactions={[row, { ...row, id: "t2", merchant: null, memo: "Different merchant" }]}
      onSeeAll={onSeeAll} onRefresh={jest.fn()} />
  </QueryClientProvider>);
  await fireEvent.press(screen.getByRole("button", { name: "Different merchant, -$5.00" }));
  expect(screen.getByRole("header", { name: "Different merchant" })).toBeOnTheScreen();
  expect(screen.getByText(/Mar 8, 2026 · Travel card/)).toBeOnTheScreen();
  expect(onSeeAll).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole("button", { name: "Close" }));
  await fireEvent.press(screen.getByRole("button", { name: "See all transactions" }));
  expect(onSeeAll).toHaveBeenCalledTimes(1);
});

test("merchant and transfer searches use a revisioned patch and conflict keeps the draft until reload", async () => {
  const refresh = jest.fn();
  const onClose = jest.fn();
  mockEdit.mockRejectedValue(new HttpError("Transaction changed since opening.", 409, null));
  await render(<QueryClientProvider client={provider()}>
    <TransactionDetailSheet transaction={row} onClose={onClose} onRefresh={refresh} />
  </QueryClientProvider>);
  await fireEvent.press(screen.getByRole("button", { name: "Merchant" }));
  await fireEvent.changeText(screen.getByLabelText("Search merchant options"), "other");
  await fireEvent.press(await screen.findByRole("button", { name: "Other store" }));
  await fireEvent.press(screen.getByRole("button", { name: "Transfer account" }));
  await fireEvent.changeText(screen.getByLabelText("Search transfer account options"), "Example CU");
  await fireEvent.press(await screen.findByRole("button", { name: "Savings, Example CU" }));
  await fireEvent.press(screen.getByRole("button", { name: "Save" }));
  expect(mockEdit).toHaveBeenCalledWith(row.id, {
    merchantId: "other", counterpartyAccountId: "bank", categoryId: "transfers",
  }, expect.objectContaining({ revision: "seen" }));
  await screen.findByText("Transaction changed since opening.");
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  expect(screen.getByText("Other store")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Discard draft and reload" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
});

test("offline manual row can correct or queue a note, but cannot review or patch the confirmed cache", async () => {
  mockOffline = true;
  mockReady = true;
  const onClose = jest.fn();
  const client = provider();
  const original = { ...row, manual: true };
  const key = ["finances-transactions", "limit=5"];
  client.setQueryData(key, { items: [original] });
  mockEdit.mockResolvedValue({ item: { ...original, why: "Offline note", localPending: true } });
  await render(<QueryClientProvider client={client}>
    <TransactionDetailSheet transaction={original} onClose={onClose} onRefresh={jest.fn()} />
  </QueryClientProvider>);
  expect(screen.getByRole("button", { name: "Edit or delete transaction" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Mark reviewed" })).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText("Note"), "Offline note");
  expect(screen.queryByRole("button", { name: "Save and mark reviewed" })).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "Save" }));
  expect(mockEdit).toHaveBeenCalledWith(row.id, { why: "Offline note" }, original);
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(client.getQueryData(key)).toEqual({ items: [original] });
  expect(mockReview).not.toHaveBeenCalled();
});

test("the filter sheet sets account and category", async () => {
  await render(<QueryClientProvider client={provider()}><Register initial={{ inboxOnly: "1" }} /></QueryClientProvider>);
  await fireEvent.press(screen.getByRole("button", { name: "Filters" }));
  await fireEvent.press(screen.getByLabelText("Account, All accounts"));
  await fireEvent.press(await screen.findByRole("radio", { name: "Savings" }));
  await fireEvent.press(screen.getByLabelText("Category, All categories"));
  await fireEvent.press(await screen.findByRole("radio", { name: "Coffee shops" }));
  await fireEvent.press(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(mockRegister.mock.lastCall?.[0].toString()).toBe("categoryId=cafe&accountId=bank&limit=50"));
});

test("save and mark reviewed sends the edits and the review together", async () => {
  mockReview.mockResolvedValue({ item: { ...row, status: "cleared", revision: "next", why: "Team",
    category: { id: "cafe", name: "Coffee shops", slug: "cafe" } } });
  await render(<QueryClientProvider client={provider()}>
    <TransactionDetailSheet transaction={row} onClose={jest.fn()} onRefresh={jest.fn()} />
  </QueryClientProvider>);
  await fireEvent.changeText(screen.getByLabelText("Note"), "Team");
  expect(screen.getByRole("button", { name: "Save and mark reviewed" })).toBeDisabled();
  await fireEvent.press(screen.getByRole("button", { name: "Category" }));
  await fireEvent.press(await screen.findByRole("button", { name: "Coffee shops" }));
  await fireEvent.press(screen.getByRole("button", { name: "Save and mark reviewed" }));
  expect(mockReview).toHaveBeenCalledWith(row.id, true, row, { categoryId: "cafe", why: "Team" });
  expect(mockEdit).not.toHaveBeenCalled();
  await screen.findByText("Saved and marked reviewed.");
});

test("closing with unsaved edits asks before discarding", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  const onClose = jest.fn();
  await render(<QueryClientProvider client={provider()}>
    <TransactionDetailSheet transaction={row} onClose={onClose} onRefresh={jest.fn()} />
  </QueryClientProvider>);
  await fireEvent.changeText(screen.getByLabelText("Note"), "Draft");
  await fireEvent.press(screen.getByRole("button", { name: "Close" }));
  expect(alert.mock.calls[0][0]).toBe("Discard changes?");
  expect(onClose).not.toHaveBeenCalled();
  alert.mockRestore();
});

test("manual entry defaults to the only account once it loads", async () => {
  const client = provider();
  const form = (accounts: FinanceAccount[]) => <QueryClientProvider client={client}>
    <ManualTransaction accounts={accounts} groups={[]} onDone={jest.fn()} />
  </QueryClientProvider>;
  const view = await render(form([]));
  expect(screen.getByLabelText("Account, Choose an account")).toBeOnTheScreen();
  await view.rerender(form([{ id: "cash", name: "Cash" } as FinanceAccount]));
  expect(screen.getByLabelText("Account, Cash")).toBeOnTheScreen();
});
