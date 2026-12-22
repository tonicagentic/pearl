import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";

import { FinancesTaxSummarySections } from "@/components/finances/finances-tax-summary-sections";
import { TaxFilingPanel } from "@/components/finances/tax-filing-panel";
import { TaxInputPanel } from "@/components/finances/tax-input-panel";
import { TaxPaymentPanel } from "@/components/finances/tax-payment-panel";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { fetchTaxSummary } from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { queryKeys } from "@/src/query-client";
import { tabOwnedHref } from "@/src/tab-owned-href";

const sections = { plan: "Plan", inputs: "Inputs", payments: "Payments", filing: "Filing" } as const;

export function MoneyTaxesScreen() {
  const router = useRouter();
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const { pending } = useFinanceState();
  const params = useLocalSearchParams<{ year?: string; section?: string }>();
  const current = new Date().getFullYear();
  const requested = Number(params.year);
  const [year, selectYear] = useState(Number.isInteger(requested) && requested >= 2018 && requested <= current + 1 ? requested : current);
  const [section, select] = useState(params.section && Object.hasOwn(sections, params.section) ? params.section : "plan");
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
    <SheetScaffold onRefresh={offline ? undefined : onChange} refreshing={query.isRefetching}>
      <View className="gap-3">
        <View className="flex-row items-center justify-between">
          <Button size="sm" variant="ghost" label="Previous" disabled={year <= 2018} onPress={() => selectYear(year - 1)} />
          <Text variant="title" weight="semibold">{year}</Text>
          <Button size="sm" variant="ghost" label="Next" disabled={year >= current + 1} onPress={() => selectYear(year + 1)} />
        </View>
        <View className="flex-row flex-wrap gap-2 justify-center">
          <Button size="sm" variant="secondary" label={`Plan ${planningYear}`}
            onPress={() => { selectYear(planningYear); select("plan"); }} />
          <Button size="sm" variant="secondary" label={`Filing ${filingYear}`}
            onPress={() => { selectYear(filingYear); select("filing"); }} />
        </View>
        <View className="flex-row flex-wrap rounded-2xl bg-muted p-1">
          {Object.entries(sections).map(([key, label]) => (
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: section === key }}
              onPress={() => select(key)}
              className={`grow min-h-11 items-center justify-center rounded-xl px-2 ${section === key ? "bg-card" : ""}`}>
              <Text variant="secondary" weight={section === key ? "semibold" : "regular"}>{label}</Text>
            </Pressable>
          ))}
        </View>
        {offline && <Text tone="muted" variant="secondary">Offline · saved data may be outdated.</Text>}
        {pending && <Text tone="muted" variant="secondary">Estimates exclude unsynced edits. Check Inputs and Payments for your changes.</Text>}
        {query.isError && <Button label="Couldn’t refresh estimate · Retry" disabled={offline} variant="secondary"
          onPress={() => void query.refetch()} />}
      </View>
      <View key={year} className="gap-3">
        {section === "plan" && (query.data ? (
          <>
            <FinancesTaxSummarySections tax={query.data} />
            <Button label="Review inputs" variant="secondary" onPress={() => select("inputs")} />
          </>
        ) : query.isFetching ? <ActivityIndicator /> : null)}
        {section === "inputs" && (
          <>
            <TaxInputPanel year={year} onChange={onChange} />
            <Button label="Tax profile" variant="quiet" onPress={() => router.push("/settings/money/tax")} />
            <Button label="Manage entities" variant="quiet" onPress={() => router.push("/settings/money/entities")} />
          </>
        )}
        {section === "payments" && <TaxPaymentPanel year={year} onChange={onChange} />}
        {section === "filing" && (
          <>
            <TaxFilingPanel year={year} onChange={onChange} />
            <Button label="Review contractors & W-9s" variant="quiet" onPress={() => router.push(tabOwnedHref("/businesses") as never)} />
            <Button label="Deductions & filed status" variant="secondary" onPress={() => select("inputs")} />
          </>
        )}
      </View>
    </SheetScaffold>
  );
}
