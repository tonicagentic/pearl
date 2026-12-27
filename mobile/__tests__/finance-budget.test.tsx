import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { FinancesBudgetPanel } from "@/components/finances/finances-budget-panel";
import { budgetTargets, groupBudgetRows, type BudgetCashFlow } from "@/lib/finance/budget-contract";

const mockPush = jest.fn();
const mockSave = jest.fn();
const mockLoad = jest.fn();
jest.mock("@/components/ui/platform-sheet", () => jest.requireActual("./helpers/platform-sheet"));
jest.mock("expo-router", () => ({ router: { push: (href: string) => mockPush(href) } }));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: false }) }));
jest.mock("@/src/query-client", () => ({ queryErrorMessage: () => "Couldn’t save" }));
jest.mock("@/src/finances-client", () => ({
  fetchBudget: (...args: unknown[]) => mockLoad(...args),
  saveBudget: (input: unknown) => mockSave(input),
}));
jest.mock("@/components/finances/finances-goals-section", () => ({ FinancesGoalsSection: () => null }));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("uniwind", () => ({ useCSSVariable: () => "#111111" }));

const summary = {
  year: 2025, month: 1, planned: 0, actual: 0, remaining: 0, inboxSpent: 5,
  rows: ["Cafe", "Books"].map(name => ({
    categoryId: name, name, groupName: "Daily", actual: 0, remaining: 0,
    archived: false, reviewed: false, cashPlan: 0,
  })),
  suggestions: ["Cafe", "Books"].map(categoryId => ({ categoryId, previousCashPlan: 0, cashPlan: 17.14 })),
};

async function mount(cashFlow?: BudgetCashFlow, rows = summary.rows) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const changeMonth = jest.fn();
  mockLoad.mockResolvedValue({ ...summary, rows, cashFlow });
  mockSave.mockResolvedValue({ ...summary, rows, cashFlow });
  await render(
    <QueryClientProvider client={client}>
      <FinancesBudgetPanel year={2025} month={1} onMonthChange={changeMonth} />
    </QueryClientProvider>,
  );
  await screen.findByText("Category targets");
  return changeMonth;
}

beforeEach(() => jest.clearAllMocks());

test("Budget steps across years, opens a precise all-account register and edits an inactive category", async () => {
  const changeMonth = await mount();
  expect(mockLoad).toHaveBeenCalledWith(2025, 1);
  await fireEvent.press(screen.getByLabelText("Previous month"));
  expect(changeMonth).toHaveBeenCalledWith({ year: 2024, month: 12 });
  expect(screen.getByText("No targets yet")).toBeTruthy();
  await fireEvent.press(screen.getByText("Add a target"));
  await fireEvent.press(screen.getByText("Cafe"));
  await fireEvent.press(screen.getByText("View transactions"));
  expect(mockPush).toHaveBeenCalledWith("/finances/transactions?year=2025&month=1&from=2025-01-01&to=2025-02-01&spendOnly=1&categoryId=Cafe");
  await fireEvent.press(screen.getByText("Add a target"));
  await fireEvent.press(screen.getByText("Books"));
  await fireEvent.changeText(screen.getByLabelText("Books target in dollars"), "12.34");
  await fireEvent.press(screen.getByText("Save target"));
  await waitFor(() => expect(mockSave).toHaveBeenCalledWith({
    action: "set_target", year: 2025, month: 1, categoryId: "Books", cashPlan: 12.34,
  }));
});

test("reviewing suggestions does not write and applying sends only checked categories", async () => {
  await mount();
  await fireEvent.press(screen.getByText("Review suggested targets"));
  await fireEvent.press(screen.getAllByRole("checkbox")[0]);
  expect(mockSave).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Apply 1 target"));
  await waitFor(() => expect(mockSave).toHaveBeenCalledWith({
    action: "apply_median_budget", year: 2025, month: 1, selected: [summary.suggestions[0]],
  }));
});

const partial: BudgetCashFlow = {
  historical: false, forecast: { revision: 1, manualReserve: null, sources: [
    { name: "Pay", taxCharacter: "w2", expectedMonthly: 4000, taxableMonthly: 5000,
      federalWithholding: 500, stateWithholding: 100, localWithholding: null },
  ] },
  expectedIncome: 4000,
  tax: { status: "partial", applied: null, monthlyEstimate: 175, year: 2025, filingStatus: "single",
    residentState: "VA", residentLocality: null, notes: ["State tax is not modeled."] },
  outstandingBills: 1500, remainingSavings: 100, postedOutflows: 2500,
  leftToSpend: null, remainingCategoryTargets: 38, categoryTargetExcess: null,
};

test("partial estimates block the headline and the forecast saves a zero manual reserve and distinct wage inputs", async () => {
  await mount(partial);
  expect(screen.getByText("Expected income")).toBeTruthy();
  expect(screen.getByText("—")).toBeTruthy();
  expect(screen.getByText(/Partial tax estimate: \$175/)).toBeTruthy();
  await fireEvent.press(screen.getByText("Set tax reserve"));
  await fireEvent.changeText(screen.getByLabelText("Manual tax reserve"), "0");
  await fireEvent.changeText(screen.getByLabelText("Source 1 take-home cash"), "4100");
  await fireEvent.changeText(screen.getByLabelText("Source 1 gross taxable wages"), "5250");
  await fireEvent.press(screen.getByText("Add another source"));
  await fireEvent.press(screen.getAllByLabelText("Type, Wages")[1]);
  await fireEvent.press(screen.getByRole("radio", { name: "Self-employment" }));
  await fireEvent.changeText(screen.getByLabelText("Source 2 name"), "Studio");
  await fireEvent.changeText(screen.getByLabelText("Source 2 expected cash"), "1000");
  await fireEvent.changeText(screen.getByLabelText("Source 2 net profit after expenses"), "900");
  await fireEvent.press(screen.getByText("Save income"));
  await waitFor(() => expect(mockSave).toHaveBeenCalledWith({
    year: 2025, month: 1, action: "set_forecast", revision: 1, manualReserve: 0,
    sources: [
      { ...partial.forecast!.sources[0], expectedMonthly: 4100, taxableMonthly: 5250 },
      { name: "Studio", taxCharacter: "schedule_c", expectedMonthly: 1000, taxableMonthly: 900,
        federalWithholding: null, stateWithholding: null, localWithholding: null },
    ],
  }));
});

test("a cash shortfall and the category target constraint render separately", async () => {
  await mount({ ...partial, leftToSpend: -100, categoryTargetExcess: 38,
    forecast: { ...partial.forecast!, manualReserve: 0 }, tax: { ...partial.tax!, applied: 0 } });
  expect(screen.getByText("$100 short")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Breakdown"));
  expect(screen.getByText("Set manually")).toBeTruthy();
  expect(screen.getByText("Remaining targets exceed what’s available by $38.")).toBeTruthy();
});

test("budget totals count only targeted categories and keep other spending separate", async () => {
  const [cafe, books] = summary.rows;
  const rows = [
    { ...cafe, cashPlan: 100, actual: 40.25, remaining: 59.75 },
    { ...books, actual: 250, remaining: -250 },
    { ...books, categoryId: "Gifts", name: "Gifts", groupName: "Other", reviewed: true },
    { ...books, categoryId: "Idle", name: "Idle" },
  ];
  const totals = budgetTargets({ rows });
  expect(totals).toMatchObject({ planned: 100, actual: 40.25, remaining: 59.75, untargetedActual: 250 });
  expect(totals.targeted.map(r => r.name)).toEqual(["Cafe", "Gifts"]);
  expect(totals.untargeted.map(r => r.name)).toEqual(["Books"]);
  expect(totals.unused.map(r => r.name)).toEqual(["Idle"]);
  expect(groupBudgetRows(totals.targeted).map(g => [g.name, g.planned, g.actual])).toEqual([["Daily", 100, 40.25], ["Other", 0, 0]]);
  await mount(undefined, rows);
  expect(screen.getByText("Left in budget")).toBeTruthy();
  expect(screen.getByText("$40.25 spent of $100")).toBeTruthy();
  expect(screen.queryByText("Books")).toBeNull();
  await fireEvent.press(screen.getByLabelText("$250 in 1 category"));
  expect(screen.getByText("Books")).toBeTruthy();
});
