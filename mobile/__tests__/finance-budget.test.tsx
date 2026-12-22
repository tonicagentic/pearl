import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { FinancesBudgetPanel } from "@/components/finances/finances-budget-panel";

const mockPush = jest.fn();
const mockSave = jest.fn();
const mockLoad = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (href: string) => mockPush(href) } }));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: false }) }));
jest.mock("@/src/query-client", () => ({ queryErrorMessage: () => "Couldn’t save" }));
jest.mock("@/src/finances-client", () => ({
  fetchBudget: (...args: unknown[]) => mockLoad(...args),
  saveBudget: (input: unknown) => mockSave(input),
}));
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

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const changeMonth = jest.fn();
  mockLoad.mockResolvedValue(summary);
  mockSave.mockResolvedValue(summary);
  await render(
    <QueryClientProvider client={client}>
      <FinancesBudgetPanel year={2025} month={1} onMonthChange={changeMonth} />
    </QueryClientProvider>,
  );
  await screen.findByText("Cafe");
  return changeMonth;
}

beforeEach(() => jest.clearAllMocks());

test("Budget steps across years, opens a precise all-account register and edits an inactive category", async () => {
  const changeMonth = await mount();
  expect(mockLoad).toHaveBeenCalledWith(2025, 1);
  await fireEvent.press(screen.getByLabelText("Previous month"));
  expect(changeMonth).toHaveBeenCalledWith({ year: 2024, month: 12 });
  await fireEvent.press(screen.getByText("Cafe"));
  expect(mockPush).toHaveBeenCalledWith("/finances/transactions?year=2025&month=1&from=2025-01-01&to=2025-02-01&spendOnly=1&categoryId=Cafe");
  await fireEvent.press(screen.getByLabelText("Edit Books target, $0"));
  await fireEvent.changeText(screen.getByLabelText("Books target in dollars"), "12.34");
  await fireEvent.press(screen.getByText("Save"));
  await waitFor(() => expect(mockSave).toHaveBeenCalledWith({
    action: "set_target", year: 2025, month: 1, categoryId: "Books", cashPlan: 12.34,
  }));
});

test("reviewing suggestions does not write and applying sends only checked categories", async () => {
  await mount();
  await fireEvent.press(screen.getByText("Review suggestions (2)"));
  await fireEvent.press(screen.getAllByRole("checkbox")[0]);
  expect(mockSave).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Apply selected (1)"));
  await waitFor(() => expect(mockSave).toHaveBeenCalledWith({
    action: "apply_median_budget", year: 2025, month: 1, selected: [summary.suggestions[0]],
  }));
});
