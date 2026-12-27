import { formatReportMoney, sumMoney } from "./report-policy";

type Upcoming = { date: string | null; amount: number | null; estimated?: boolean };

/** The display is a prefix of the same dated rows counted by both windows. */
export function summarizeUpcoming<T extends Upcoming>(items: T[], now: Date, limit = 24) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const day = 86_400_000;
  const dated = items
    .filter((item) => item.date && Date.parse(item.date) >= today)
    .sort((a, b) => Date.parse(a.date!) - Date.parse(b.date!));

  function within(days: number) {
    // Include the entire last calendar day, not only items due at midnight.
    const rows = dated.filter((row) => Date.parse(row.date!) < today + (days + 1) * day);
    const amounts = rows.flatMap((row) => row.amount === null ? [] : [row.amount]);
    const total = sumMoney(amounts);
    const estimates = rows.filter((row) => row.estimated);
    const estimatedTotal = sumMoney(estimates.map((row) => row.amount ?? 0));
    const missing = rows.length - amounts.length;
    return {
      count: rows.length,
      unpricedCount: missing,
      total,
      totalLabel: missing ? `${formatReportMoney(total)} + ${missing} unpriced` : formatReportMoney(total),
      estimatedCount: estimates.length,
      estimatedTotal,
      estimatedTotalLabel: formatReportMoney(estimatedTotal),
    };
  }

  return {
    upcomingNext30Days: within(30),
    upcomingNext90Days: within(90),
    upcoming: dated.slice(0, limit),
  };
}
