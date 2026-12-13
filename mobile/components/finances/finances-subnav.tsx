import {
  HorizontalPillSubnav,
  type PillSubnavTab,
} from "@/components/ui/horizontal-pill-subnav";

export type FinancesTab = "overview" | "taxes";

export const FINANCES_TABS: readonly PillSubnavTab<FinancesTab>[] = [
  { key: "overview", label: "Overview" },
  { key: "taxes", label: "Taxes" },
] as const;

/** In-view Finances tabs — clean 2-pill Overview | Taxes switcher. */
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
