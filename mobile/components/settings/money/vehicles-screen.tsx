import { useState } from "react";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsSection,
} from "@/components/ui/settings-form";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { RetryBanner } from "@/components/ui/retry-banner";
import {
  createFinanceVehicle,
  fetchFinanceVehicles,
  type FinanceVehicleListItem,
} from "@/src/finances-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

export function MoneyVehiclesScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.financesVehicles,
    queryFn: fetchFinanceVehicles,
  });
  const vehicles: FinanceVehicleListItem[] = query.data?.vehicles ?? [];
  const loading = query.isLoading;
  const [actionError, setActionError] = useState<string | null>(null);
  const loadError = query.error
    ? queryErrorMessage(query.error, "Could not load vehicles.")
    : null;
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const onCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setActionError(null);
    try {
      const vehicle = await createFinanceVehicle({ name: name.trim() });
      setName("");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.financesVehicles,
      });
      router.push(`/settings/money/vehicles/${vehicle.id}`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not create vehicle.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading && vehicles.length === 0) {
    return <LoadingCenter />;
  }

  if (query.isError && !query.data) {
    return (
      <SettingsForm>
        <ErrorState
          title="Could not load vehicles"
          message={loadError ?? "Could not load vehicles."}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      </SettingsForm>
    );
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

      {actionError ? (
        <SettingsFormText tone="destructive">{actionError}</SettingsFormText>
      ) : null}
      {loadError ? (
        <RetryBanner
          message={loadError}
          onPress={() => void query.refetch()}
        />
      ) : null}

      <SettingsSection title="Vehicles">
        {vehicles.length === 0 ? (
          <SettingsFormText tone="secondary">No vehicles yet.</SettingsFormText>
        ) : (
          vehicles.map((v) => (
            <SettingsButton
              key={v.id}
              label={`${v.title} · ${v.ownershipLabel}`}
              onPress={() => router.push(`/settings/money/vehicles/${v.id}`)}
            />
          ))
        )}
      </SettingsSection>
    </SettingsForm>
  );
}
