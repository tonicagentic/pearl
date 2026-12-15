import { useState } from "react";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsLabeledValue,
  SettingsPicker,
  SettingsSection,
} from "@/components/ui/settings-form";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { RetryBanner } from "@/components/ui/retry-banner";
import {
  createFinanceHealthPlan,
  fetchFinanceHealth,
  fetchFinanceHomes,
  fetchFinanceVehicles,
  type FinanceHomeListItem,
  type FinanceVehicleListItem,
  type HealthPlan,
} from "@/src/finances-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

const COVERAGE = [
  { value: "medical", label: "Medical" },
  { value: "dental", label: "Dental" },
  { value: "vision", label: "Vision" },
] as const;

export function MoneyInsuranceScreen() {
  const router = useRouter();
  const year = new Date().getFullYear();
  const queryClient = useQueryClient();
  const healthQuery = useQuery({
    queryKey: queryKeys.financesHealth,
    queryFn: () => fetchFinanceHealth(year),
  });
  const vehiclesQuery = useQuery({
    queryKey: queryKeys.financesVehicles,
    queryFn: fetchFinanceVehicles,
  });
  const homesQuery = useQuery({
    queryKey: queryKeys.financesHomes,
    queryFn: fetchFinanceHomes,
  });
  const plans: HealthPlan[] = healthQuery.data?.plans ?? [];
  const vehicles: FinanceVehicleListItem[] =
    vehiclesQuery.data?.vehicles ?? [];
  const homes: FinanceHomeListItem[] = homesQuery.data?.homes ?? [];
  const loading =
    healthQuery.isLoading || vehiclesQuery.isLoading || homesQuery.isLoading;
  const allMissing =
    !healthQuery.data && !vehiclesQuery.data && !homesQuery.data;
  const loadError =
    healthQuery.error ?? vehiclesQuery.error ?? homesQuery.error;
  const loadErrorMessage = loadError
    ? queryErrorMessage(loadError, "Could not load insurance.")
    : null;
  const retrying =
    healthQuery.isRefetching ||
    vehiclesQuery.isRefetching ||
    homesQuery.isRefetching;
  const refetchFailed = () => {
    if (healthQuery.isError) void healthQuery.refetch();
    if (vehiclesQuery.isError) void vehiclesQuery.refetch();
    if (homesQuery.isError) void homesQuery.refetch();
  };
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [carrier, setCarrier] = useState("");
  const [planName, setPlanName] = useState("");
  const [coverageType, setCoverageType] = useState("medical");
  const [premiumMonthly, setPremiumMonthly] = useState("");

  const onCreate = async () => {
    if (!carrier.trim() || !planName.trim()) return;
    setBusy(true);
    setActionError(null);
    try {
      await createFinanceHealthPlan({
        year,
        coverageType,
        carrier: carrier.trim(),
        planName: planName.trim(),
        premiumMonthly: Number(premiumMonthly) || 0,
      });
      setCarrier("");
      setPlanName("");
      setPremiumMonthly("");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.financesHealth,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not create plan.");
    } finally {
      setBusy(false);
    }
  };

  if (loading && allMissing) {
    return <LoadingCenter />;
  }

  if (loadErrorMessage && allMissing) {
    return (
      <SettingsForm>
        <ErrorState
          title="Could not load insurance"
          message={loadErrorMessage}
          onRetry={refetchFailed}
          retrying={retrying}
        />
      </SettingsForm>
    );
  }

  return (
    <SettingsForm>
      <SettingsSection title={`Health plans (${year})`}>
        <SettingsField
          label="Carrier"
          value={carrier}
          onChangeText={setCarrier}
        />
        <SettingsField
          label="Plan name"
          value={planName}
          onChangeText={setPlanName}
        />
        <SettingsPicker
          label="Coverage"
          selection={coverageType}
          optionItems={COVERAGE}
          onSelectionChange={setCoverageType}
        />
        <SettingsField
          label="Monthly premium"
          value={premiumMonthly}
          onChangeText={setPremiumMonthly}
        />
      </SettingsSection>
      <SettingsSection>
        <SettingsButton
          disabled={busy || !carrier.trim() || !planName.trim()}
          label={busy ? "Adding…" : "Add health plan"}
          onPress={() => void onCreate()}
        />
      </SettingsSection>

      {actionError ? (
        <SettingsFormText tone="destructive">{actionError}</SettingsFormText>
      ) : null}
      {loadErrorMessage ? (
        <RetryBanner message={loadErrorMessage} onPress={refetchFailed} />
      ) : null}

      <SettingsSection title="Your plans">
        {plans.length === 0 ? (
          <SettingsFormText tone="secondary">
            No health plans yet.
          </SettingsFormText>
        ) : (
          plans.map((p) => (
            <SettingsLabeledValue
              key={p.id}
              label={`${p.carrier} · ${p.planName}`}
              value={`${p.coverageType} · ${p.premiumMonthlyLabel}/mo`}
            />
          ))
        )}
      </SettingsSection>

      <SettingsSection title="Auto insurance">
        {vehicles.length === 0 ? (
          <SettingsFormText tone="secondary">
            No vehicles yet.
          </SettingsFormText>
        ) : (
          vehicles.map((v) => (
            <SettingsButton
              key={v.id}
              label={v.title}
              onPress={() => router.push(`/settings/money/vehicles/${v.id}`)}
            />
          ))
        )}
      </SettingsSection>

      <SettingsSection title="Home insurance">
        {homes.length === 0 ? (
          <SettingsFormText tone="secondary">No homes yet.</SettingsFormText>
        ) : (
          homes.map((h) => (
            <SettingsButton
              key={h.id}
              label={h.name}
              onPress={() => router.push(`/settings/money/homes/${h.id}`)}
            />
          ))
        )}
      </SettingsSection>
    </SettingsForm>
  );
}
