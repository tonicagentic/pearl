import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { FinancesPlanPanel } from "@/components/finances/finances-plan-panel";

const mockResolve = jest.fn();
const mockLoad = jest.fn();
jest.mock("@/components/ui/platform-sheet", () => jest.requireActual("./helpers/platform-sheet"));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: false }) }));
jest.mock("@/src/offline/finance-query", () => ({
  useFinanceQuery: jest.requireActual("@tanstack/react-query").useQuery,
  useFinanceState: () => ({ ready: true, pending: false }),
}));
jest.mock("@/src/query-client", () => ({
  queryKeys: { financesPlanSummary: (y: number, m: number) => ["finances-plan", y, m] },
  showQueryErrorBanner: () => false,
}));
jest.mock("@/src/finances-client", () => ({
  fetchPlanSummary: () => mockLoad(),
  resolveBillSuggestion: (...args: unknown[]) => mockResolve(...args),
}));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("uniwind", () => ({ useCSSVariable: () => "#111111" }));

test("review evidence, skip one occurrence and confirm the refreshed estimate without duplicating it", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const due = { count: 1, total: 15.5, totalLabel: "$15.50", estimatedCount: 1, estimatedTotal: 15.5, estimatedTotalLabel: "$15.50" };
  const none = { count: 0, total: 0, totalLabel: "$0", unpricedCount: 0 };
  const suggestion = {
    id: "radio", revision: "jan", name: "Radio", amount: 15.5, amountLabel: "$15.50",
    cadence: "monthly", nextDate: "2027-01-05", nextDateLabel: "Jan 5", hitCount: 4, estimated: true,
    samples: [{ id: "payment", dateLabel: "Dec 5", amountLabel: "$15.50" }],
  };
  const plan = {
    goals: [], future: { plan: { monthlyContribution: 0 }, portfolio: {} },
    envelopeTotals: { plannedLabel: "$100", actualLabel: "$15.50", goalsSetAsideLabel: "$0" },
    upcomingNext30Days: due, upcomingNext90Days: due, billSuggestions: [suggestion],
    upcoming: [{ id: "estimate", title: "Radio", estimated: true, date: "2027-01-05", amountLabel: "$15.50" }],
  };
  const skipped = {
    ...plan, upcomingNext30Days: none,
    upcoming: [{ ...plan.upcoming[0], date: "2027-02-05" }],
    billSuggestions: [{ ...suggestion, revision: "feb", nextDate: "2027-02-05", nextDateLabel: "Feb 5" }],
    confirmedUpcoming: { upcoming: [], upcomingNext30Days: none, upcomingNext90Days: none },
  };
  const bill = { ...skipped.upcoming[0], id: "confirmed", estimated: false, kind: "bill" };
  const tax = { id: "tax", title: "Federal taxes", kind: "tax", date: "2027-02-10", amountLabel: null };
  mockLoad.mockResolvedValueOnce(plan).mockResolvedValueOnce(skipped).mockResolvedValue({
    ...skipped, billSuggestions: [], upcoming: [bill, tax],
    confirmedUpcoming: {
      upcoming: [bill, tax], upcomingNext30Days: none,
      upcomingNext90Days: { count: 2, total: 15.5, totalLabel: "$15.50 + 1 unpriced", unpricedCount: 1 },
    },
  });
  await render(<QueryClientProvider client={client}>
    <FinancesPlanPanel year={2026} month={12} />
  </QueryClientProvider>);
  await fireEvent.press(await screen.findByText(/4 charges/));
  expect(screen.getByText("Nothing due")).toBeTruthy();
  expect(screen.getByText("Dec 5")).toBeTruthy();
  await fireEvent.press(screen.getByText("Skip once"));
  await screen.findByText(/Next Feb 5/);
  expect(mockResolve).toHaveBeenCalledWith("radio", { action: "skip", revision: "jan" });
  await fireEvent.press(screen.getByText("90 days"));
  expect(screen.getByText("No confirmed payments in the next 90 days.")).toBeTruthy();
  await fireEvent.press(screen.getByText(/4 charges/));
  await fireEvent.press(screen.getByText("Add as bill"));
  await screen.findByText(/Bill · Feb 5/);
  expect(mockResolve).toHaveBeenLastCalledWith("radio", { action: "accept", revision: "feb" });
  expect(screen.queryByText("Suggested bills")).toBeNull();
  expect(screen.getByText("2 items · 1 without an amount")).toBeTruthy();
  expect(screen.getByText("No amount")).toBeTruthy();
});
