import {
  HorizontalPillSubnav,
  type PillSubnavTab,
} from "@/components/ui/horizontal-pill-subnav";

export type FinancesTab =
  | "spend"
  | "income"
  | "plan"
  | "accounts"
  | "reconcile";

export const FINANCES_TABS: readonly PillSubnavTab<FinancesTab>[] = [
  { key: "spend", label: "Spend" },
  { key: "income", label: "Income" },
  { key: "plan", label: "Plan" },
  { key: "accounts", label: "Accounts" },
  { key: "reconcile", label: "Reconcile" },
] as const;

/** In-view Finances tabs — shared pill pattern. */
export function FinancesSubnav({
  tab,
  onTabChange,
}: {
  readonly tab: FinancesTab;
  readonly onTabChange: (tab: FinancesTab) => void;
}) {
  return (
    <HorizontalPillSubnav
      tabs={FINANCES_TABS}
      value={tab}
      onChange={onTabChange}
    />
  );
}
