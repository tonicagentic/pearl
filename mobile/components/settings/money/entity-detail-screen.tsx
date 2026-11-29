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
  fetchFinanceEntities,
  patchFinanceEntity,
  type FinanceEntity,
} from "@/src/finances-client";

const TAX_CLASS_OPTIONS = [
  { value: "disregarded", label: "Disregarded LLC (pass-through)" },
  { value: "partnership", label: "Partnership" },
  { value: "s_corp", label: "S corporation" },
  { value: "c_corp", label: "C corporation" },
] as const;

export function MoneyEntityDetailScreen({
  entityId,
}: {
  readonly entityId: string;
}) {
  const router = useRouter();
  const [entity, setEntity] = useState<FinanceEntity | null>(null);
  const [youId, setYouId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [taxClass, setTaxClass] = useState("disregarded");
  const [notes, setNotes] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchFinanceEntities();
      setYouId(res.youId);
      const found = res.entities.find((e) => e.id === entityId) ?? null;
      setEntity(found);
      if (found) {
        setName(found.name);
        setTaxClass(found.taxClass);
        setNotes(found.notes ?? "");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load entity.");
    } finally {
      setLoading(false);
    }
  }, [entityId]);

  useEffect(() => {
    void load();
  }, [load]);

  const isYou = entity?.id === youId;

  const onSave = async () => {
    if (!entity) return;
    setSaving(true);
    setError(null);
    setHint(null);
    try {
      await patchFinanceEntity(entity.id, {
        name: name.trim(),
        taxClass: isYou ? "individual" : taxClass,
        notes: notes.trim() || null,
      });
      setHint("Saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !entity) {
    return <ActivityIndicator accessibilityLabel="Loading entity" />;
  }

  if (!entity) {
    return (
      <SettingsForm>
        <SettingsFormText tone="destructive">
          {error ?? "Entity not found."}
        </SettingsFormText>
        <SettingsSection>
          <SettingsButton
            label="Back to entities"
            onPress={() => router.push("/settings/money/entities")}
          />
        </SettingsSection>
      </SettingsForm>
    );
  }

  return (
    <SettingsForm>
      <SettingsSection title="Entity">
        <SettingsField
          label="Name"
          value={name}
          onChangeText={setName}
        />
        {isYou ? (
          <SettingsFormText tone="secondary">
            Tax class · Individual (you)
          </SettingsFormText>
        ) : (
          <SettingsPicker
            label="Tax class"
            value={taxClass}
            optionItems={TAX_CLASS_OPTIONS}
            onValueChange={setTaxClass}
          />
        )}
        <SettingsField
          label="Notes"
          value={notes}
          onChangeText={setNotes}
          multiline
        />
      </SettingsSection>

      {entity.owners && entity.owners.length > 0 ? (
        <SettingsSection title="Ownership">
          {entity.owners.map((o) => (
            <SettingsFormText key={o.ownerEntityId} tone="secondary">
              {o.ownerName} · {o.percent}%
            </SettingsFormText>
          ))}
        </SettingsSection>
      ) : null}

      {error ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
      ) : null}
      {hint ? (
        <SettingsFormText tone="secondary">{hint}</SettingsFormText>
      ) : null}

      <SettingsSection>
        <SettingsButton
          disabled={saving || !name.trim()}
          label={saving ? "Saving…" : "Save"}
          onPress={() => void onSave()}
        />
      </SettingsSection>
    </SettingsForm>
  );
}
