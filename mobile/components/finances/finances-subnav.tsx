import {
  HorizontalPillSubnav,
  type PillSubnavTab,
} from "@/components/ui/horizontal-pill-subnav";

export type FinancesTab = "overview" | "budget" | "taxes";

export const FINANCES_TABS: readonly PillSubnavTab<FinancesTab>[] = [
  { key: "overview", label: "Overview" },
  { key: "budget", label: "Budget" },
  { key: "taxes", label: "Taxes" },
] as const;

/** In-view Finances tabs. */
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
