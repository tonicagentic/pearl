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
  createFinanceHome,
  fetchFinanceHomes,
  type FinanceHomeListItem,
} from "@/src/finances-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

export function MoneyHomesScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.financesHomes,
    queryFn: fetchFinanceHomes,
  });
  const homes: FinanceHomeListItem[] = query.data?.homes ?? [];
  const loading = query.isLoading;
  const [actionError, setActionError] = useState<string | null>(null);
  const loadError = query.error
    ? queryErrorMessage(query.error, "Could not load homes.")
    : null;
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const onCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setActionError(null);
    try {
      const home = await createFinanceHome({ name: name.trim() });
      setName("");
      await queryClient.invalidateQueries({ queryKey: queryKeys.financesHomes });
      router.push(`/settings/money/homes/${home.id}`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not create home.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading && homes.length === 0) {
    return <LoadingCenter />;
  }

  if (query.isError && !query.data) {
    return (
      <SettingsForm>
        <ErrorState
          title="Could not load homes"
          message={loadError ?? "Could not load homes."}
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
          placeholder="New home name"
          onChangeText={setName}
        />
      </SettingsSection>
      <SettingsSection>
        <SettingsButton
          disabled={busy || !name.trim()}
          label={busy ? "Adding…" : "Add home"}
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

      <SettingsSection title="Homes">
        {homes.length === 0 ? (
          <SettingsFormText tone="secondary">No homes yet.</SettingsFormText>
        ) : (
          homes.map((h) => (
            <SettingsButton
              key={h.id}
              label={
                h.isPrimary
                  ? `${h.name} · Primary`
                  : h.locality
                    ? `${h.name} · ${h.locality}`
                    : h.name
              }
              onPress={() => router.push(`/settings/money/homes/${h.id}`)}
            />
          ))
        )}
      </SettingsSection>
    </SettingsForm>
  );
}
