import type { Metadata } from "next";
import { Suspense } from "react";

import { FinancesHub } from "@/components/finances/finances-hub";
import type { BankFeed, FinanceAccount } from "@/components/finances/api";
import {
  FinancesCard,
  FinancesLoading,
} from "@/components/finances/finances-shell";
import { buildAccountsPayload } from "@/lib/finance/api-v1";
import { withUserDb } from "@/lib/finance/db";
import { currentYearMonth } from "@/lib/finance/money";
import { getMonthSpendSummaryCached } from "@/lib/finance/spend-cache";
import type { MonthSpendSummary } from "@/lib/finance/spend-summary";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Finances",
};

export default function FinancesPage() {
  return (
    <Suspense fallback={<FinancesLoading label="Loading finances…" />}>
      <ResolvedFinances />
    </Suspense>
  );
}

async function ResolvedFinances() {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus);

  if (!viewer || setupStatus.storageMode !== "database") {
    return (
      <FinancesCard message="Sign in with durable storage configured to see finances." />
    );
  }

  if (!process.env.FINANCE_DATABASE_URL) {
    return (
      <FinancesCard message="Finance database is not configured for this environment." />
    );
  }

  const { year, month } = currentYearMonth();
  const [accountsPayload, initialSpend] = await Promise.all([
    withUserDb(viewer.id, () => buildAccountsPayload()),
    getMonthSpendSummaryCached(viewer.id, year, month).catch(() => null),
  ]);

  return (
    <FinancesHub
      initialAccounts={accountsPayload.accounts as FinanceAccount[]}
      initialArchivedAccounts={accountsPayload.archivedAccounts}
      initialFeeds={accountsPayload.feeds as BankFeed[]}
      initialSpend={initialSpend as MonthSpendSummary | null}
      initialYear={year}
      initialMonth={month}
    />
  );
}
