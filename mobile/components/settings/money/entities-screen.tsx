import { useState } from "react";
import { useRouter } from "expo-router";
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
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { RetryBanner } from "@/components/ui/retry-banner";
import {
  createFinanceEntity,
  fetchFinanceEntities,
  type FinanceEntity,
} from "@/src/finances-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

const TAX_CLASS_OPTIONS = [
  { value: "disregarded", label: "Disregarded LLC (pass-through)" },
  { value: "partnership", label: "Partnership" },
  { value: "s_corp", label: "S corporation" },
  { value: "c_corp", label: "C corporation" },
] as const;

function taxClassLabel(taxClass: string) {
  if (taxClass === "individual") return "Individual";
  return (
    TAX_CLASS_OPTIONS.find((o) => o.value === taxClass)?.label ?? taxClass
  );
}

export function MoneyEntitiesScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.financesEntities,
    queryFn: fetchFinanceEntities,
  });
  const entities: FinanceEntity[] = query.data?.entities ?? [];
  const youId = query.data?.youId ?? null;
  const loading = query.isLoading;
  const [actionError, setActionError] = useState<string | null>(null);
  const loadError = query.error
    ? queryErrorMessage(query.error, "Could not load entities.")
    : null;
  const [name, setName] = useState("");
  const [taxClass, setTaxClass] = useState("disregarded");
  const [busy, setBusy] = useState(false);

  const onCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await createFinanceEntity({
        name: name.trim(),
        taxClass,
        ownerId: youId,
        percent: 100,
      });
      setName("");
      setTaxClass("disregarded");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.financesEntities,
      });
      router.push(`/settings/money/entities/${res.createdId}`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not create entity.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading && entities.length === 0) {
    return <LoadingCenter />;
  }

  if (query.isError && !query.data) {
    return (
      <SettingsForm>
        <ErrorState
          title="Could not load entities"
          message={loadError ?? "Could not load entities."}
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
          placeholder="LLC or business name"
          onChangeText={setName}
        />
        <SettingsPicker
          label="Tax class"
          selection={taxClass}
          optionItems={TAX_CLASS_OPTIONS}
          onSelectionChange={setTaxClass}
        />
      </SettingsSection>
      <SettingsSection>
        <SettingsButton
          disabled={busy || !name.trim()}
          label={busy ? "Adding…" : "Add entity"}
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

      <SettingsSection title="Entities">
        {entities.length === 0 ? (
          <SettingsFormText tone="secondary">No entities yet.</SettingsFormText>
        ) : (
          entities.map((e) => {
            const isYou = e.id === youId;
            return (
              <SettingsButton
                key={e.id}
                label={
                  isYou
                    ? `${e.name} · You`
                    : `${e.name} · ${taxClassLabel(e.taxClass)}`
                }
                onPress={() =>
                  router.push(`/settings/money/entities/${e.id}`)
                }
              />
            );
          })
        )}
      </SettingsSection>
    </SettingsForm>
  );
}
