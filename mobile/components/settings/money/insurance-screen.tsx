import { useState } from "react";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsLabeledValue,
  SettingsPicker,
  SettingsSection,
} from "@/components/ui/settings-form";
import { LoadingCenter } from "@/components/ui/loading-center";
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
  const loadError =
    healthQuery.error ?? vehiclesQuery.error ?? homesQuery.error;
  const [actionError, setActionError] = useState<string | null>(null);
  const error =
    actionError ??
    (loadError ? queryErrorMessage(loadError, "Could not load insurance.") : null);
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

  if (loading && plans.length === 0 && vehicles.length === 0) {
    return <LoadingCenter />;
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

      {error ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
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
