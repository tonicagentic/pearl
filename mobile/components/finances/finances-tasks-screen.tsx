import { FinancesScreen } from "@/components/finances/finances-screen";

/** @deprecated Prefer FinancesScreen tabs; kept for any lingering imports. */
export function FinancesTasksScreen() {
  return <FinancesScreen initialTab="tasks" />;
}
