import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { FinancesReconcilePanel } from "@/components/finances/finances-reconcile-panel";

const mockPage = jest.fn();
const mockReview = jest.fn();
const mockReviewOne = jest.fn();
const mockPatch = jest.fn();
const mockStatement = jest.fn();
const mockSave = jest.fn();
const mockPreview = jest.fn();
const mockPick = jest.fn();
const mockDelete = jest.fn();
let mockOffline = false;
jest.mock("@/components/ui/platform-sheet", () => jest.requireActual("./helpers/platform-sheet"));
const mockDays: Date[] = [];
jest.mock("@expo/ui/community/datetime-picker", () => ({
  DateTimePicker: ({ onValueChange }: { onValueChange: (event: unknown, date: Date) => void }) => {
    const ReactNative = jest.requireActual<typeof import("react-native")>("react-native");
    const ReactLocal = jest.requireActual<typeof import("react")>("react");
    return ReactLocal.createElement(ReactNative.Pressable, {
      testID: "date-picker", onPress: () => onValueChange({}, mockDays.shift()!),
    });
  },
}));
jest.mock("expo-router", () => ({ useFocusEffect: () => {} }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: () => mockPick() }));
jest.mock("expo-file-system", () => ({
  Paths: { cache: { uri: "file:///cache" } },
  File: class {
    uri = "file:///cache/test.csv";
    exists = true;
    size = 80;
    text = async () => "Date,Amount,Memo\n2026-01-01,5,Cafe";
    delete = () => mockDelete();
  },
}));
jest.mock("uniwind", () => ({ useCSSVariable: () => "#111111" }));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("@/components/finances/finance-automation-review", () => ({ FinanceAutomationReview: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  SafeAreaView: jest.requireActual<typeof import("react-native")>("react-native").View,
}));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: mockOffline }) }));
jest.mock("@/src/query-client", () => ({
  queryKeys: {
    financesAccounts: ["finances-accounts"],
    financesCategories: ["finances-categories"],
    financesBills: ["finances-bills"],
    financesMerchants: ["finances-merchants"],
    financesUncleared: (id: string) => ["finances-uncleared", id],
  },
}));
jest.mock("@/src/finances-client", () => ({
  fetchFinanceAccounts: async () => ({ accounts: [{ id: "card", name: "My card", type: "credit", entityName: "Home", unclearedCount: 152 }] }),
  fetchFinanceCategories: async () => ({ groups: [{ id: "food", name: "Food", categories:
    Array.from({ length: 15 }, (_, i) => ({ id: String(i), name: `Category ${i}` })) }] }),
  fetchFinanceMerchants: async () => ({ merchants: [] }),
  fetchFinanceBills: async () => ({ bills: Array.from({ length: 12 }, (_, i) =>
    ({ id: String(i), name: `Bill ${i}`, amountLabel: "$5", cadence: "monthly", isActive: true })) }),
  fetchUncleared: (...args: unknown[]) => mockPage(...args),
  reconcileFinanceAccount: (...args: unknown[]) => mockReview(...args),
  reviewFinanceTransaction: (...args: unknown[]) => mockReviewOne(...args),
  patchFinanceTransaction: (...args: unknown[]) => mockPatch(...args),
}));
jest.mock("@/src/finance-statements", () => ({
  fetchStatements: async () => ({ statements: [{ id: "s", start: "2026-01-01", end: "2026-01-31", lineCount: 2 }], liability: true, currency: "USD" }),
  fetchStatement: () => mockStatement(),
  saveStatement: (...args: unknown[]) => mockSave(...args),
  previewCsv: (...args: unknown[]) => mockPreview(...args),
}));

const posted = [
  { id: "a", date: "2026-01-01", cents: -500, memo: "Cafe" },
  { id: "b", date: "2026-01-02", cents: 500, memo: "Refund" },
];
const draft = {
  id: "s", start: "2026-01-01", end: "2026-01-31", openingCents: 100, endingCents: 100,
  currency: "USD", liability: true, revision: 1, lineCount: 2, posted, matches: [],
  unmatchedIds: ["a", "b"], unmatchedCsv: [], stale: [], history: [],
  activityCents: 0, calculatedCents: 100, differenceCents: 0, exceptions: ["2 lines still need matching."],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockOffline = false;
  mockStatement.mockResolvedValue(draft);
  mockPage.mockResolvedValue({ items: [], total: 0, nextCursor: null });
  mockSave.mockResolvedValue({ id: "s" });
});

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: mockOffline ? Infinity : 0 } } });
  if (mockOffline) {
    client.setQueryData(["finances-accounts"], { accounts: [{ id: "card", name: "My card", entityName: "Home", unclearedCount: 152 }] });
    client.setQueryData(["finances-statements", "card"], { statements: [draft], liability: true, currency: "USD" });
    client.setQueryData(["finances-statements", "card", "s"], draft);
  }
  await render(<QueryClientProvider client={client}><FinancesReconcilePanel /></QueryClientProvider>);
  await screen.findByText("Statements");
}

test("all 152 review lines load, with uncategorized rows excluded and skips explained", async () => {
  const rows = Array.from({ length: 152 }, (_, i) => ({
    id: String(i), memo: `Review ${i}`, amountLabel: "$1", date: "2026-01-31",
    category: i ? { id: "food", name: "Food", slug: "food" } : null,
  }));
  mockPage.mockImplementation(async (_, cursor) => cursor
    ? { items: rows.slice(100), total: 152, nextCursor: null }
    : { items: rows.slice(0, 100), total: 152, nextCursor: "next" });
  mockReview.mockResolvedValue({
    updated: 150, skipped: 1, reasons: { "Already reviewed": 1 },
    skippedRows: [{ id: "151", reason: "Already reviewed" }],
  });
  await mount();
  await fireEvent.press(await screen.findByText("Load more (100 of 152)"));
  await screen.findByText("Review 151");
  expect(mockPage).toHaveBeenCalledWith("card", "next");
  await fireEvent.press(screen.getByText("Select ready transactions"));
  await fireEvent.press(screen.getByText("Mark reviewed (151)"));
  expect(mockReview).toHaveBeenCalledWith("card", rows.slice(1).map((r) => r.id));
  await screen.findByText(/Skipped 1\.\s+1 · Already reviewed/);
  await fireEvent.press(screen.getByText("Show skipped transactions"));
  await screen.findByText(/Jan 31.* · Review 151 · \$1\s+Already reviewed/);
}, 20000);

test("queue rows open shared detail, expose all choices, and review against the row revision", async () => {
  const row = { id: "x", date: "2026-01-01", memo: "Example", amount: -5, amountLabel: "-$5",
    type: "expense", status: "inbox", category: null, revision: "initial" };
  mockPage.mockResolvedValue({ items: [row], total: 1, nextCursor: null });
  const edited = { ...row, revision: "edited", billId: "11", category: { id: "14", name: "Category 14", slug: "food" },
    status: "categorized" };
  mockPatch.mockResolvedValue({ item: edited });
  mockReviewOne.mockResolvedValue({ item: { ...edited, revision: "reviewed", status: "cleared" } });
  await mount();
  const open = await screen.findByRole("button", { name: "Open Example" });
  expect(screen.queryByRole("checkbox", { name: "Select Example for batch review" })).toBeNull();
  await fireEvent.press(open);
  expect(screen.getByRole("button", { name: "Mark reviewed" })).toBeDisabled();
  await fireEvent.press(screen.getByRole("button", { name: "Category" }));
  await fireEvent.changeText(screen.getByLabelText("Search category options"), "Category 14");
  await fireEvent.press(await screen.findByRole("button", { name: "Category 14" }));
  await fireEvent.press(screen.getByRole("button", { name: "Bill" }));
  await fireEvent.changeText(screen.getByLabelText("Search bill options"), "Bill 11");
  await fireEvent.press(await screen.findByRole("button", { name: /^Bill 11,/ }));
  await fireEvent.press(screen.getByRole("button", { name: "Save" }));
  expect(mockPatch).toHaveBeenCalledWith("x", { categoryId: "14", billId: "11" }, expect.objectContaining({ revision: "initial" }));
  await screen.findByText("Saved.");
  await fireEvent.press(screen.getByRole("button", { name: "Mark reviewed" }));
  expect(mockReviewOne).toHaveBeenCalledWith("x", true, expect.objectContaining({ revision: "edited" }));
  await screen.findByRole("button", { name: "Undo review" });
  expect(mockReview).not.toHaveBeenCalled();
});

test("a zero balance difference cannot close unresolved lines; matches save with revision and evidence", async () => {
  await mount();
  await fireEvent.press(screen.getByText("Statements"));
  await fireEvent.press(await screen.findByLabelText(/^Resume draft, /));
  await screen.findByText("Difference");
  expect(screen.getByText("2 lines still need matching.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Close statement" })).toBeDisabled();
  await fireEvent.press(screen.getAllByText("Match to statement")[0]);
  expect(mockSave).toHaveBeenCalledWith("card", { action: "match", id: "s", revision: 1, line: posted[0], csvIndex: null });
  expect(mockReview).not.toHaveBeenCalled();
});

test("closing is an explicit confirmation, never automatic", async () => {
  mockStatement.mockResolvedValue({ ...draft, matches: posted.map((l) => ({ ...l, csvIndex: null })), unmatchedIds: [], exceptions: [] });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  await mount();
  await fireEvent.press(screen.getByText("Statements"));
  await fireEvent.press(await screen.findByLabelText(/^Resume draft, /));
  await fireEvent.press(await screen.findByText("Close statement"));
  expect(alert).toHaveBeenCalled();
  expect(mockSave).not.toHaveBeenCalled();
  alert.mockRestore();
});

test("a card CSV preview is separate from saving the independent balances and line count", async () => {
  mockPick.mockResolvedValue({ canceled: false, assets: [{ uri: "file:///cache/test.csv" }] });
  mockPreview.mockResolvedValue({ rows: [posted[0]] });
  await mount();
  await fireEvent.press(screen.getByText("Statements"));
  await fireEvent.press(await screen.findByText("New statement"));
  mockDays.push(new Date(2026, 0, 1, 12), new Date(2026, 0, 31, 12));
  for (const label of ["Start date", "End date"]) {
    await fireEvent.press(screen.getByLabelText(`${label}, not set`));
    await fireEvent.press(screen.getByTestId("date-picker"));
    await fireEvent.press(screen.getByLabelText(new RegExp(`^${label}, `)));
  }
  await fireEvent.press(screen.getByText("Compare with a CSV (optional)"));
  await fireEvent.press(screen.getByText("Choose CSV"));
  await screen.findByText(/1 CSV line/);
  expect(mockDelete).toHaveBeenCalled();
  expect(mockSave).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText("Opening balance"), "20.10");
  await fireEvent.changeText(screen.getByLabelText("Ending balance"), "25.10");
  await fireEvent.changeText(screen.getByLabelText("Number of transactions"), "1");
  await fireEvent.press(screen.getByText("Save draft"));
  await waitFor(() => expect(mockSave).toHaveBeenCalledWith("card", {
    action: "create", terms: { start: draft.start, end: draft.end, openingCents: 2010, endingCents: 2510, lineCount: 1 },
    csv: expect.objectContaining({ positiveSpend: true }),
  }));
});

test("repeat CSV purchases require an explicit choice of line", async () => {
  mockStatement.mockResolvedValue({ ...draft, csv: [posted[0], posted[0]], unmatchedCsv: [0, 1] });
  await mount();
  await fireEvent.press(screen.getByText("Statements"));
  await fireEvent.press(await screen.findByLabelText(/^Resume draft, /));
  await fireEvent.press(await screen.findByText("Choose from 2 CSV lines"));
  expect(mockSave).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Match CSV #2 · Cafe"));
  expect(mockSave).toHaveBeenCalledWith("card", { action: "match", id: "s", revision: 1, line: posted[0], csvIndex: 1 });
});

test("changed closed statement exposes its saved lines without reopening or overwriting", async () => {
  mockStatement.mockResolvedValue({
    ...draft, closedAt: "2026-02-01T00:00:00Z", changed: true,
    posted: [], matches: posted.map((row) => ({ ...row, csvIndex: null })),
  });
  await mount();
  await fireEvent.press(screen.getByText("Statements"));
  await fireEvent.press(await screen.findByLabelText(/^Resume draft, /));
  await screen.findByText(/changed after closing/);
  await fireEvent.press(screen.getByText("View snapshot"));
  expect(screen.getByText("Cafe")).toBeTruthy();
  expect(screen.getByText("$5")).toBeTruthy();
  expect(screen.getByText("Reopen statement")).toBeTruthy();
  expect(screen.queryByText("Edit statement details")).toBeNull();
  expect(mockSave).not.toHaveBeenCalled();
});

test("offline statement access never queues a close or creates a draft", async () => {
  mockOffline = true;
  await mount();
  await fireEvent.press(screen.getByText("Statements"));
  await screen.findByText("New statement");
  expect(screen.getByRole("button", { name: "New statement" })).toBeDisabled();
  await fireEvent.press(screen.getByLabelText(/^Resume draft, /));
  await screen.findByText("Close statement");
  expect(screen.getByRole("button", { name: "Close statement" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Edit statement details" })).toBeDisabled();
  expect(mockPage).not.toHaveBeenCalled();
  expect(mockStatement).not.toHaveBeenCalled();
  expect(mockSave).not.toHaveBeenCalled();
});
