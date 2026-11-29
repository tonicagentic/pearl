import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator } from "react-native";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsPicker,
  SettingsSection,
} from "@/components/settings/native";
import {
  fetchFinanceVehicle,
  patchFinanceVehicle,
  type FinanceVehicleDetail,
} from "@/src/finances-client";

const OWNERSHIP = [
  { value: "own", label: "Own" },
  { value: "lease", label: "Lease" },
  { value: "borrow", label: "Borrow" },
] as const;

const CADENCE = [
  { value: "monthly", label: "Monthly" },
  { value: "semi_annual", label: "Semi-annual" },
  { value: "annual", label: "Annual" },
] as const;

export function MoneyVehicleDetailScreen({
  vehicleId,
}: {
  readonly vehicleId: string;
}) {
  const [vehicle, setVehicle] = useState<FinanceVehicleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setVehicle(await fetchFinanceVehicle(vehicleId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load vehicle.");
    } finally {
      setLoading(false);
    }
  }, [vehicleId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onSave = async () => {
    if (!vehicle) return;
    setSaving(true);
    setError(null);
    setHint(null);
    try {
      setVehicle(
        await patchFinanceVehicle(vehicle.id, {
          name: vehicle.name,
          ownership: vehicle.ownership,
          make: vehicle.make,
          model: vehicle.model,
          year: vehicle.year,
          estimatedValue: vehicle.estimatedValue,
          insuranceCarrier: vehicle.insuranceCarrier,
          insurancePolicyNumber: vehicle.insurancePolicyNumber,
          insuranceAmount: vehicle.insuranceAmount,
          insuranceCadence: vehicle.insuranceCadence,
          insuranceRenewsOn: vehicle.insuranceRenewsOn,
          notes: vehicle.notes,
        }),
      );
      setHint("Saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !vehicle) {
    return <ActivityIndicator accessibilityLabel="Loading vehicle" />;
  }

  if (!vehicle) {
    return (
      <SettingsForm>
        <SettingsFormText tone="destructive">
          {error ?? "Vehicle not found."}
        </SettingsFormText>
      </SettingsForm>
    );
  }

  return (
    <SettingsForm>
      <SettingsSection title="Vehicle">
        <SettingsField
          label="Name"
          value={vehicle.name}
          onChangeText={(value) => setVehicle({ ...vehicle, name: value })}
        />
        <SettingsPicker
          label="Ownership"
          selection={vehicle.ownership}
          optionItems={OWNERSHIP}
          onSelectionChange={(value) =>
            setVehicle({ ...vehicle, ownership: value })
          }
        />
        <SettingsField
          label="Make"
          value={vehicle.make ?? ""}
          onChangeText={(value) =>
            setVehicle({ ...vehicle, make: value || null })
          }
        />
        <SettingsField
          label="Model"
          value={vehicle.model ?? ""}
          onChangeText={(value) =>
            setVehicle({ ...vehicle, model: value || null })
          }
        />
        <SettingsField
          label="Year"
          value={vehicle.year != null ? String(vehicle.year) : ""}
          onChangeText={(value) =>
            setVehicle({
              ...vehicle,
              year: value.trim() === "" ? null : Number(value),
            })
          }
        />
        <SettingsField
          label="Estimated value"
          value={
            vehicle.estimatedValue != null
              ? String(vehicle.estimatedValue)
              : ""
          }
          onChangeText={(value) =>
            setVehicle({
              ...vehicle,
              estimatedValue: value.trim() === "" ? null : Number(value),
            })
          }
        />
        <SettingsField
          label="Notes"
          value={vehicle.notes ?? ""}
          multiline
          onChangeText={(value) =>
            setVehicle({ ...vehicle, notes: value || null })
          }
        />
      </SettingsSection>

      <SettingsSection title="Auto insurance">
        <SettingsField
          label="Carrier"
          value={vehicle.insuranceCarrier ?? ""}
          onChangeText={(value) =>
            setVehicle({ ...vehicle, insuranceCarrier: value || null })
          }
        />
        <SettingsField
          label="Policy number"
          value={vehicle.insurancePolicyNumber ?? ""}
          onChangeText={(value) =>
            setVehicle({
              ...vehicle,
              insurancePolicyNumber: value || null,
            })
          }
        />
        <SettingsField
          label="Premium amount"
          value={
            vehicle.insuranceAmount != null
              ? String(vehicle.insuranceAmount)
              : ""
          }
          onChangeText={(value) =>
            setVehicle({
              ...vehicle,
              insuranceAmount: value.trim() === "" ? null : Number(value),
            })
          }
        />
        <SettingsPicker
          label="Cadence"
          selection={vehicle.insuranceCadence}
          optionItems={CADENCE}
          onSelectionChange={(value) =>
            setVehicle({ ...vehicle, insuranceCadence: value })
          }
        />
        <SettingsField
          label="Renews on"
          value={vehicle.insuranceRenewsOn ?? ""}
          placeholder="YYYY-MM-DD"
          onChangeText={(value) =>
            setVehicle({
              ...vehicle,
              insuranceRenewsOn: value || null,
            })
          }
        />
      </SettingsSection>

      {error ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
      ) : null}
      {hint ? (
        <SettingsFormText tone="secondary">{hint}</SettingsFormText>
      ) : null}

      <SettingsSection>
        <SettingsButton
          disabled={saving}
          label={saving ? "Saving…" : "Save vehicle"}
          onPress={() => void onSave()}
        />
      </SettingsSection>
    </SettingsForm>
  );
}
