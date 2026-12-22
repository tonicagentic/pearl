import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { FinancesPlanPanel } from "@/components/finances/finances-plan-panel";

const mockResolve = jest.fn();
const mockLoad = jest.fn();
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
  const due = { count: 1, totalLabel: "$15.50", estimatedCount: 1, estimatedTotalLabel: "$15.50" };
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
    ...plan, upcomingNext30Days: { count: 0, totalLabel: "$0" },
    upcoming: [{ ...plan.upcoming[0], date: "2027-02-05" }],
    billSuggestions: [{ ...suggestion, revision: "feb", nextDate: "2027-02-05", nextDateLabel: "Feb 5" }],
  };
  mockLoad.mockResolvedValueOnce(plan).mockResolvedValueOnce(skipped).mockResolvedValue({
    ...skipped, billSuggestions: [], upcomingNext90Days: { ...due, estimatedCount: 0 },
    upcoming: [{ ...skipped.upcoming[0], id: "confirmed", estimated: false, kind: "bill" }],
  });
  await render(<QueryClientProvider client={client}>
    <FinancesPlanPanel year={2026} month={12} />
  </QueryClientProvider>);
  await fireEvent.press(await screen.findByText(/4 charges/));
  expect(screen.getByText("Dec 5 · $15.50")).toBeTruthy();
  await fireEvent.press(screen.getByText("Skip once"));
  await screen.findByText(/next Feb 5/);
  expect(mockResolve).toHaveBeenCalledWith("radio", { action: "skip", revision: "jan" });
  expect(screen.queryByText(/in estimated bills/)).toBeNull();
  await fireEvent.press(screen.getByText("90d"));
  expect(screen.getByText("Includes $15.50 in estimated bills")).toBeTruthy();
  await fireEvent.press(screen.getByText("Confirm"));
  await screen.findByText("Radio · bill");
  expect(mockResolve).toHaveBeenLastCalledWith("radio", { action: "accept", revision: "feb" });
  expect(screen.queryByText(/in estimated bills/)).toBeNull();
  expect(screen.getByText("next 90 days · 1 item")).toBeTruthy();
  expect(screen.getByText(/spent \$15.50/)).toBeTruthy();
});
