import { FinancesScreen } from "@/components/finances/finances-screen";

/** @deprecated Prefer FinancesScreen tabs; kept for any lingering imports. */
export function FinancesTransactionsScreen() {
  return <FinancesScreen initialTab="transactions" />;
}
