import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsLabeledValue,
  SettingsPicker,
  SettingsSection,
} from "@/components/settings/native";
import {
  createFinanceHealthPlan,
  fetchFinanceHealth,
  fetchFinanceHomes,
  fetchFinanceVehicles,
  type FinanceHomeListItem,
  type FinanceVehicleListItem,
  type HealthPlan,
} from "@/src/finances-client";

const COVERAGE = [
  { value: "medical", label: "Medical" },
  { value: "dental", label: "Dental" },
  { value: "vision", label: "Vision" },
] as const;

export function MoneyInsuranceScreen() {
  const router = useRouter();
  const year = new Date().getFullYear();
  const [plans, setPlans] = useState<HealthPlan[]>([]);
  const [vehicles, setVehicles] = useState<FinanceVehicleListItem[]>([]);
  const [homes, setHomes] = useState<FinanceHomeListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [carrier, setCarrier] = useState("");
  const [planName, setPlanName] = useState("");
  const [coverageType, setCoverageType] = useState("medical");
  const [premiumMonthly, setPremiumMonthly] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [health, v, h] = await Promise.all([
        fetchFinanceHealth(year),
        fetchFinanceVehicles(),
        fetchFinanceHomes(),
      ]);
      setPlans(health.plans);
      setVehicles(v.vehicles);
      setHomes(h.homes);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load insurance.",
      );
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreate = async () => {
    if (!carrier.trim() || !planName.trim()) return;
    setBusy(true);
    setError(null);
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
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create plan.");
    } finally {
      setBusy(false);
    }
  };

  if (loading && plans.length === 0 && vehicles.length === 0) {
    return <ActivityIndicator accessibilityLabel="Loading insurance" />;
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
              variant="plain"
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
              variant="plain"
              label={h.name}
              onPress={() => router.push(`/settings/money/homes/${h.id}`)}
            />
          ))
        )}
      </SettingsSection>
    </SettingsForm>
  );
}
