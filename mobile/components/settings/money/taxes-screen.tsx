import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";

import { FinanceButton as Button, FinanceCard, FinanceRow, PeriodStepper, SegmentedControl } from "@/components/finances/finance-ui";
import { FinancesTaxSummarySections } from "@/components/finances/finances-tax-summary-sections";
import { TaxFilingPanel } from "@/components/finances/tax-filing-panel";
import { TaxInputPanel } from "@/components/finances/tax-input-panel";
import { TaxPaymentPanel } from "@/components/finances/tax-payment-panel";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { fetchTaxSummary } from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { queryKeys } from "@/src/query-client";
import { tabOwnedHref } from "@/src/tab-owned-href";

const sections = [
  { value: "plan", label: "Plan" },
  { value: "inputs", label: "Inputs" },
  { value: "payments", label: "Payments" },
  { value: "filing", label: "Filing" },
] as const;
type Section = typeof sections[number]["value"];

type Scaffold = typeof SheetScaffold;

export function MoneyTaxesScreen({ scaffold: Scaffold = SheetScaffold }: { scaffold?: Scaffold } = {}) {
  const router = useRouter();
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const { pending } = useFinanceState();
  const params = useLocalSearchParams<{ year?: string; section?: string }>();
  const current = new Date().getFullYear();
  const requested = Number(params.year);
  const initialYear = Number.isInteger(requested) && requested >= 2018 && requested <= current + 1 ? requested : current;
  const initialSection: Section = sections.find(s => s.value === params.section)?.value ?? "plan";
  const [year, selectYear] = useState(initialYear);
  const [section, select] = useState<Section>(initialSection);
  const route = `${params.year ?? ""}:${params.section ?? ""}`;
  const [seenRoute, setSeenRoute] = useState(route);
  if (route !== seenRoute) {
    setSeenRoute(route);
    selectYear(initialYear);
    select(initialSection);
  }
  const query = useQuery({
    queryKey: queryKeys.financesTaxSummary(year),
    queryFn: () => fetchTaxSummary(year),
    staleTime: 0,
  });
  const plan = query.data?.planning;
  const planningYear = plan?.planningYear ?? current;
  const filingYear = plan?.filingYear ?? current - 1;
  const onChange = () => { void invalidateFinanceQueries(client); };

  return (
    <Scaffold onRefresh={offline ? undefined : onChange} refreshing={query.isRefetching}>
      <View className="gap-3">
        <PeriodStepper label={`${year} tax year`} unit="year" previousDisabled={year <= 2018} nextDisabled={year >= current + 1}
          onPrevious={() => selectYear(year - 1)} onNext={() => selectYear(year + 1)} />
        <SegmentedControl options={sections} value={section} onChange={select} />
        {offline && <Text variant="secondary">You’re offline. Saved data may be out of date.</Text>}
        {pending && <Text variant="secondary">Estimates will update once your changes sync.</Text>}
        {query.isError && !offline && <RetryBanner message="Couldn’t refresh estimate." onPress={() => void query.refetch()} />}
      </View>
      <View key={year} className="gap-6">
        {section === "plan" && (query.data ? (
          <>
            <FinancesTaxSummarySections tax={query.data} />
            <Button label={plan?.totals ? "Review inputs" : "Set up taxes"} variant={plan?.totals ? "secondary" : "primary"}
              onPress={() => select("inputs")} />
            {year !== filingYear ? (
              <FinanceCard flush>
                <FinanceRow title={`File your ${filingYear} return`} subtitle="Documents and filing checklist"
                  onPress={() => { selectYear(filingYear); select("filing"); }} />
              </FinanceCard>
            ) : null}
          </>
        ) : query.isFetching ? <ActivityIndicator /> : null)}
        {section === "inputs" && (
          <>
            <TaxInputPanel year={year} onChange={onChange} />
            <FinanceCard flush>
              <FinanceRow title="Tax profile" subtitle="Personal details for your return" onPress={() => router.push("/settings/money/tax")} />
              <FinanceRow divider title="Entities" subtitle="People and businesses that earn income"
                onPress={() => router.push("/settings/money/entities")} />
            </FinanceCard>
          </>
        )}
        {section === "payments" && <TaxPaymentPanel year={year} onChange={onChange} />}
        {section === "filing" && (
          <>
            <TaxFilingPanel year={year} onChange={onChange} />
            <FinanceCard flush>
              <FinanceRow title="Deductions and filing date" onPress={() => select("inputs")} />
              <FinanceRow divider title="Contractors and W-9s" onPress={() => router.push(tabOwnedHref("/businesses") as never)} />
              {year !== planningYear ? (
                <FinanceRow divider title={`Plan for ${planningYear}`}
                  onPress={() => { selectYear(planningYear); select("plan"); }} />
              ) : null}
            </FinanceCard>
          </>
        )}
      </View>
    </Scaffold>
  );
}
