import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsSection,
} from "@/components/settings/native";
import {
  createFinanceVehicle,
  fetchFinanceVehicles,
  type FinanceVehicleListItem,
} from "@/src/finances-client";

export function MoneyVehiclesScreen() {
  const router = useRouter();
  const [vehicles, setVehicles] = useState<FinanceVehicleListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchFinanceVehicles();
      setVehicles(res.vehicles);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load vehicles.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const vehicle = await createFinanceVehicle({ name: name.trim() });
      setName("");
      router.push(`/settings/money/vehicles/${vehicle.id}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create vehicle.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading && vehicles.length === 0) {
    return <ActivityIndicator accessibilityLabel="Loading vehicles" />;
  }

  return (
    <SettingsForm>
      <SettingsSection title="Add">
        <SettingsField
          label="Name"
          value={name}
          placeholder="New vehicle name"
          onChangeText={setName}
        />
      </SettingsSection>
      <SettingsSection>
        <SettingsButton
          disabled={busy || !name.trim()}
          label={busy ? "Adding…" : "Add vehicle"}
          onPress={() => void onCreate()}
        />
      </SettingsSection>

      {error ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
      ) : null}

      <SettingsSection title="Vehicles">
        {vehicles.length === 0 ? (
          <SettingsFormText tone="secondary">No vehicles yet.</SettingsFormText>
        ) : (
          vehicles.map((v) => (
            <SettingsButton
              key={v.id}
              variant="plain"
              label={`${v.title} · ${v.ownershipLabel}`}
              onPress={() => router.push(`/settings/money/vehicles/${v.id}`)}
            />
          ))
        )}
      </SettingsSection>
    </SettingsForm>
  );
}
