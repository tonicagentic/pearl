import type { Metadata } from "next";
import { Suspense } from "react";

import { FinancesHub } from "@/components/finances/finances-hub";
import {
  FinancesCard,
  FinancesLoading,
} from "@/components/finances/finances-shell";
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

  return <FinancesHub />;
}
