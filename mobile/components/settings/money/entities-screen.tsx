import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsPicker,
  SettingsSection,
} from "@/components/settings/native";
import {
  createFinanceEntity,
  fetchFinanceEntities,
  type FinanceEntity,
} from "@/src/finances-client";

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
  const [entities, setEntities] = useState<FinanceEntity[]>([]);
  const [youId, setYouId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [taxClass, setTaxClass] = useState("disregarded");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchFinanceEntities();
      setEntities(res.entities);
      setYouId(res.youId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load entities.");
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
      const res = await createFinanceEntity({
        name: name.trim(),
        taxClass,
        ownerId: youId,
        percent: 100,
      });
      setName("");
      setTaxClass("disregarded");
      router.push(`/settings/money/entities/${res.createdId}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create entity.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading && entities.length === 0) {
    return <ActivityIndicator accessibilityLabel="Loading entities" />;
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
          value={taxClass}
          optionItems={TAX_CLASS_OPTIONS}
          onValueChange={setTaxClass}
        />
      </SettingsSection>
      <SettingsSection>
        <SettingsButton
          disabled={busy || !name.trim()}
          label={busy ? "Adding…" : "Add entity"}
          onPress={() => void onCreate()}
        />
      </SettingsSection>

      {error ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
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
                variant="plain"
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
