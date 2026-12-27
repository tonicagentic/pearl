import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { MoneyTaxesScreen } from "@/components/settings/money/taxes-screen";
import { FinancesConnectionsPanel } from "@/components/finances/finances-connections-screen";
import { SpendCategoryList } from "@/components/finances/spend-category-list";
import { bankProgress, bankSummary } from "@/src/bank-progress";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { redirectSystemPath } from "../app/+native-intent";

const mockHttp = jest.fn();
const mockPush = jest.fn();
const mockAccounts = jest.fn();
const mockExchange = jest.fn();
const mockOpen = jest.fn();
const mockToken = jest.fn();
const mockRemove = jest.fn();
const mockSync = jest.fn();
const mockSummary = jest.fn();
const mockEntities = [{ id: "me", name: "Home", taxClass: "individual" }, { id: "llc", name: "Studio", taxClass: "disregarded" }];
jest.mock("@/components/ui/platform-sheet", () => jest.requireActual("./helpers/platform-sheet"));
jest.mock("expo-router", () => ({
  router: { push: (href: string) => mockPush(href) },
  usePathname: () => "/more/finances/spend",
  useRouter: () => ({}), useLocalSearchParams: () => ({ year: "2025", section: "payments" }),
  useFocusEffect: () => {},
}));
jest.mock("@/components/settings/sheet-scaffold", () => ({ SheetScaffold: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("@/components/finances/tax-input-panel", () => ({ TaxInputPanel: () => null }));
jest.mock("@/components/finances/tax-filing-panel", () => ({ TaxFilingPanel: () => null }));
jest.mock("@/src/auth", () => ({ useAuth: () => ({ viewerName: "Test" }) }));
jest.mock("@/src/plaid-link", () => ({ openPlaidLink: (input: unknown) => mockOpen(input) }));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: false }) }));
jest.mock("@/src/http", () => ({ authedJson: (...args: unknown[]) => mockHttp(...args) }));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("uniwind", () => ({ useCSSVariable: () => "#111111" }));
jest.mock("@/src/query-client", () => ({
  queryKeys: {
    financesAccounts: ["finances-accounts"], financesEntities: ["finances-entities"],
    financesTaxSummary: (year: number) => ["finances-tax-summary", year],
  },
  showQueryErrorBanner: () => false,
  queryErrorMessage: () => "Error",
}));
jest.mock("@/src/finances-client", () => ({
  fetchTaxSummary: (year: number) => mockSummary(year),
  fetchFinanceAccounts: () => mockAccounts(),
  fetchFinanceEntities: async () => ({ entities: mockEntities, youId: "me" }),
  createPlaidLinkToken: (id: string) => mockToken(id),
  exchangePlaidToken: (input: unknown) => mockExchange(input),
  removeFinancePlaidItem: (id: string) => mockRemove(id),
  syncFinancePlaidItem: (id: string, allowRefresh?: boolean) => mockSync(id, allowRefresh),
}));

const feed = {
  id: "bank", status: "awaiting_bank", institutionName: "Sample", accountCount: 1,
  lastSyncedAt: "2026-01-03T15:00:00Z", lastRefreshedAt: "2026-01-03T14:58:00Z",
  lastSuccessfulUpdate: "2026-01-02T14:00:00Z", updatedAt: "2026-01-03T15:00:00Z",
};
function client() {
  return new QueryClient({ defaultOptions: {
    queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity },
  } });
}
beforeEach(() => {
  jest.resetAllMocks();
  mockToken.mockResolvedValue({ linkToken: "sandbox" });
  mockAccounts.mockResolvedValue({ accounts: [], feeds: [feed], archivedAccounts: [] });
  mockExchange.mockResolvedValue({ feeds: [feed], itemId: "bank" });
});
afterEach(() => jest.restoreAllMocks());

test("a net-zero group keeps both cents and refunds, and drilldowns retain the report scope", async () => {
  const group = { groupId: "food", groupName: "Food" };
  await render(<SpendCategoryList accountId="card" entityId="me" summary={{
    year: 2026, month: 1, label: "January", from: "2026-01-01", to: "2026-02-01",
    totalSpent: 0, totalSpentLabel: "$0", groups: [{ groupId: "food", name: "Food", amount: 0 }],
    categories: [
      { ...group, categoryId: "cafe", name: "Cafe", amount: -1.12 },
      { ...group, categoryId: "market", name: "Market", amount: 1.12 },
    ],
  }} />);
  await fireEvent.press(screen.getByLabelText("Food, $0"));
  expect(screen.getByLabelText("Market, $1.12")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Cafe, -$1.12"));
  expect(mockPush).toHaveBeenCalledWith("/finances/categories/cafe?year=2026&month=1&accountId=card&entityId=me");
});

test("January debit is not credited before confirmation and matches the previous year's manual entry once", async () => {
  const confirm = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  mockSummary.mockImplementation(async year => ({ year, activities: [], limitations: [], notes: [] }));
  mockHttp.mockResolvedValue({
    candidates: [{ id: "irs", date: "2026-01-15", amount: 350, account: "Studio", memo: "IRS" }],
    payments: [{ id: "voucher", date: "2026-01-13", jurisdiction: "federal", amount: 350, transactionId: null }],
  });
  await render(<QueryClientProvider client={client()}><MoneyTaxesScreen /></QueryClientProvider>);
  await screen.findByText(/Studio$/);
  await fireEvent.press(screen.getByLabelText("Paid to: Federal"));
  await fireEvent.press(screen.getByText(/Match to Federal payment/));
  expect(mockHttp).toHaveBeenCalledTimes(1);
  expect(confirm.mock.calls[0][1]).toContain("tax year 2025");
  await act(async () => confirm.mock.calls[0][2]?.[1]?.onPress?.());
  await waitFor(() => expect(mockHttp).toHaveBeenCalledWith("/api/v1/tax/events", {
    method: "POST", json: {
      year: 2025, date: "2026-01-15", amount: 350, confirmed: true, jurisdiction: "federal",
      transactionId: "irs", matchId: "voucher", type: "estimated_payment",
    },
  }));
  mockHttp.mockResolvedValue({ candidates: [], payments: [] });
  await fireEvent.press(screen.getByLabelText("Next year"));
  await screen.findByText("No estimates recorded for 2026.");
  expect(screen.queryByText(/Studio$/)).toBeNull();
  expect(mockHttp).toHaveBeenCalledWith("/api/v1/tax/events?year=2026");
});

test("Link cancel, OAuth return, owner choice and status check preserve the intended bank", async () => {
  mockOpen.mockImplementationOnce(({ onExit }) => onExit())
    .mockImplementationOnce(({ onSuccess }) => onSuccess("test-public", "Sample"));
  const onLinked = jest.fn();
  await render(<QueryClientProvider client={client()}><FinancesConnectionsPanel onLinked={onLinked} /></QueryClientProvider>);
  await screen.findByText(/Waiting for bank/);
  expect(screen.queryByText(/Bank changes to review/)).toBeNull();
  expect(mockToken).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText("Link bank"));
  expect(mockExchange).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText(/^Owner for new accounts/));
  await fireEvent.press(screen.getByRole("radio", { name: "Studio" }));
  await fireEvent.press(screen.getByLabelText("Link bank"));
  await waitFor(() => expect(onLinked).toHaveBeenCalledTimes(1));
  expect(mockExchange).toHaveBeenCalledWith(expect.objectContaining({ entityId: "llc", publicToken: "test-public" }));
  const path = "https://pearl.diy/plaid-oauth?state=test";
  expect(redirectSystemPath({ initial: false, path })).toBeNull();
  expect(redirectSystemPath({ initial: true, path })).toBe("/settings/money/bank-feeds");
  mockSync.mockResolvedValue({});
  await fireEvent.press(screen.getByLabelText("Check status for Sample"));
  expect(mockSync).toHaveBeenCalledWith("bank", false);
});

test("banks needing action appear first with separate bank and import timestamps", async () => {
  mockAccounts.mockResolvedValue({
    accounts: [], archivedAccounts: [],
    feeds: [feed, { ...feed, id: "retry", institutionName: "Retry Bank", status: "error", lastSyncedAt: null }],
  });
  mockSync.mockResolvedValue({});
  await render(<QueryClientProvider client={client()}><FinancesConnectionsPanel /></QueryClientProvider>);
  await screen.findByText("Needs attention");
  expect(screen.getAllByRole("header").map((heading) => heading.props.children))
    .toEqual(["Needs attention", "Other connections"]);
  expect(screen.getAllByText(/Last checked by bank:/)).toHaveLength(2);
  expect(screen.getByText("Last imported by Pearl: Not yet")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Retry sync for Retry Bank"));
  expect(mockSync).toHaveBeenCalledWith("retry", true);
});

test("reconnect uses Link for the affected bank and bank changes appear when present", async () => {
  const reconnect = { ...feed, status: "login_required", reviewCount: 1 };
  mockAccounts.mockResolvedValue({ accounts: [], archivedAccounts: [], feeds: [reconnect] });
  mockOpen.mockImplementationOnce(({ onExit }) => onExit());
  mockHttp.mockResolvedValue({ items: [], nextCursor: null });
  await render(<QueryClientProvider client={client()}><FinancesConnectionsPanel /></QueryClientProvider>);
  await fireEvent.press(await screen.findByLabelText("Reconnect for Sample"));
  expect(mockToken).toHaveBeenCalledWith("bank");
  expect(mockSync).not.toHaveBeenCalled();
  expect(screen.getByText("Bank changes to review (1)")).toBeTruthy();
  await screen.findByText("No bank changes to review.");
  expect(mockHttp).toHaveBeenCalledWith("/api/v1/plaid/reviews?cursor=");
});

test("choosing newly available accounts updates the existing bank without exchanging a new token", async () => {
  mockAccounts.mockResolvedValue({ accounts: [], feeds: [{ ...feed, newAccountsAvailable: true }], archivedAccounts: [] });
  mockOpen.mockImplementationOnce(({ onSuccess }) => onSuccess(null, "Sample"));
  await render(<QueryClientProvider client={client()}><FinancesConnectionsPanel /></QueryClientProvider>);
  await screen.findByText("New accounts available");
  await fireEvent.press(screen.getByText("Choose accounts"));
  await waitFor(() => expect(mockExchange).toHaveBeenCalledWith({ plaidItemId: "bank" }));
  expect(mockToken).toHaveBeenCalledWith("bank");
});

test("archive has its own confirmation and relink uses the original owner even when another is selected", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  mockRemove.mockImplementation(async () => {
    mockAccounts.mockResolvedValue({ accounts: [], feeds: [], archivedAccounts: [
      { id: "a", entityName: "Studio", entityId: "llc", name: "Card" },
    ] });
    return { revoked: true };
  });
  mockHttp.mockResolvedValue({ items: [], nextCursor: null });
  mockOpen.mockImplementation(({ onSuccess }) => onSuccess("test-public", "Sample"));
  await render(<QueryClientProvider client={client()}><FinancesConnectionsPanel /></QueryClientProvider>);
  await fireEvent.press(await screen.findByRole("button", { name: "Manage Sample" }));
  await fireEvent.press(screen.getByLabelText("Disconnect Sample"));
  expect(mockRemove).not.toHaveBeenCalled();
  await act(async () => alert.mock.calls[0][2]?.[1]?.onPress?.());
  await fireEvent.press(await screen.findByRole("button", { name: "Archived accounts (1)" }));
  await fireEvent.press(screen.getByText("Delete archive…"));
  expect(alert.mock.calls[1][0]).toContain("permanently");
  expect(mockHttp.mock.calls.some(call => call[1]?.method === "DELETE")).toBe(false);
  await fireEvent.press(screen.getByText("Relink bank"));
  await waitFor(() => expect(mockExchange).toHaveBeenCalledWith(expect.objectContaining({ entityId: "llc", relinkAccountId: "a" })));
});

test("partial failures stay visible; writes invalidate all finance keys and no unrelated data", async () => {
  expect(bankProgress({ ...feed, status: "active" })).toBe("Waiting for bank");
  expect(bankSummary([feed, { ...feed, status: "error" }])).toBe("Update failed");
  expect(bankSummary([feed, { ...feed, status: "login_required" }])).toBe("Reconnect needed");
  const cache = client();
  const keys = [["finances", 2026, 1], ["finances-tax-summary", 2025], ["finances-accounts"], ["notes"]];
  keys.forEach(key => cache.setQueryData(key, "sample"));
  await invalidateFinanceQueries(cache);
  expect(keys.map(key => cache.getQueryState(key)?.isInvalidated)).toEqual([true, true, true, false]);
});
