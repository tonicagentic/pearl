import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsPicker,
  SettingsSection,
} from "@/components/ui/settings-form";
import { LoadingCenter } from "@/components/ui/loading-center";
import {
  fetchFinanceVehicle,
  patchFinanceVehicle,
  type FinanceVehicleDetail,
} from "@/src/finances-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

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

export function MoneyVehicleDetailScreen(props: {
  readonly vehicleId: string;
}) {
  return <MoneyVehicleDetailScreenInner key={props.vehicleId} {...props} />;
}

function MoneyVehicleDetailScreenInner({
  vehicleId,
}: {
  readonly vehicleId: string;
}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.financesVehicle(vehicleId),
    queryFn: () => fetchFinanceVehicle(vehicleId),
  });
  // Local edits; `null` means "use the loaded vehicle".
  const [draft, setDraft] = useState<FinanceVehicleDetail | null>(null);
  const vehicle: FinanceVehicleDetail | null = draft ?? query.data ?? null;
  const setVehicle = setDraft;
  const loading = query.isLoading;
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const error =
    actionError ??
    (query.error ? queryErrorMessage(query.error, "Could not load vehicle.") : null);
  const [hint, setHint] = useState<string | null>(null);

  const onSave = async () => {
    if (!vehicle) return;
    setSaving(true);
    setActionError(null);
    setHint(null);
    try {
      const saved = await patchFinanceVehicle(vehicle.id, {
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
        });
      queryClient.setQueryData(queryKeys.financesVehicle(vehicleId), saved);
      setDraft(null);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.financesVehicles,
        exact: true,
      });
      setHint("Saved.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !vehicle) {
    return <LoadingCenter />;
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
