import { useState } from "react";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { financeId } from "@/src/offline/finance";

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
  fetchFinanceEntities,
  patchFinanceEntity,
  type FinanceEntity,
} from "@/src/finances-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

const TAX_CLASS_OPTIONS = [
  { value: "disregarded", label: "Disregarded LLC (pass-through)" },
  { value: "partnership", label: "Partnership" },
  { value: "s_corp", label: "S corporation" },
  { value: "c_corp", label: "C corporation" },
] as const;

export function MoneyEntityDetailScreen(props: {
  readonly entityId: string;
}) {
  return <MoneyEntityDetailScreenInner key={props.entityId} {...props} />;
}

function MoneyEntityDetailScreenInner({
  entityId,
}: {
  readonly entityId: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.financesEntity(entityId),
    queryFn: async () => {
      const res = await fetchFinanceEntities();
      return {
        youId: res.youId,
        entity: res.entities.find((e) => e.id === financeId(entityId)) ?? null,
      };
    },
  });
  const entity: FinanceEntity | null = query.data?.entity ?? null;
  const youId = query.data?.youId ?? null;
  const loading = query.isLoading;
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const error =
    actionError ??
    (query.error ? queryErrorMessage(query.error, "Could not load entity.") : null);
  const [hint, setHint] = useState<string | null>(null);
  // Local edits; `null` means "use the loaded entity value".
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [taxClassDraft, setTaxClassDraft] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const name = nameDraft ?? entity?.name ?? "";
  const taxClass = taxClassDraft ?? entity?.taxClass ?? "disregarded";
  const notes = notesDraft ?? entity?.notes ?? "";
  const setName = setNameDraft;
  const setTaxClass = setTaxClassDraft;
  const setNotes = setNotesDraft;

  const isYou = entity?.id === youId;

  const onSave = async () => {
    if (!entity) return;
    setSaving(true);
    setActionError(null);
    setHint(null);
    try {
      await patchFinanceEntity(entity.id, {
        name: name.trim(),
        taxClass: isYou ? "individual" : taxClass,
        notes: notes.trim() || null,
      });
      setHint("Saved.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.financesEntities,
      });
      setNameDraft(null);
      setTaxClassDraft(null);
      setNotesDraft(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !entity) {
    return <LoadingCenter />;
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
            selection={taxClass}
            optionItems={TAX_CLASS_OPTIONS}
            onSelectionChange={setTaxClass}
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
              {`${o.ownerName} · ${o.percent}%`}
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
