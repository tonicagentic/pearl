import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsSection,
} from "@/components/ui/settings-form";
import { LoadingCenter } from "@/components/ui/loading-center";
import {
  formatMeasurements,
  parseMeasurements,
  type MeasurementParts,
} from "@/src/profile-physical";
import { fetchProfile, saveProfile } from "@/src/profile-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

/**
 * Profile → Shop. Clothing sizes are stored on the same profile
 * measurements Pearl already uses for fit.
 */
export function ShopScreen() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.profile,
    queryFn: fetchProfile,
  });
  const [draft, setDraft] = useState<MeasurementParts | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedHint, setSavedHint] = useState<string | null>(null);

  const loadError =
    query.isError && query.data === undefined
      ? queryErrorMessage(query.error, "Failed to load clothing sizes.")
      : null;
  const error = actionError ?? loadError;

  const baseForm = useMemo<MeasurementParts | null>(() => {
    if (query.data !== undefined) {
      return parseMeasurements(query.data?.measurements);
    }
    if (query.isError) return parseMeasurements(null);
    return null;
  }, [query.data, query.isError]);
  const form = draft ?? baseForm;

  const setSize = (key: keyof MeasurementParts, value: string) => {
    const current = draft ?? baseForm;
    if (current) setDraft({ ...current, [key]: value });
    setSavedHint(null);
  };

  const onSave = () => {
    if (!form || saving) return;
    setSaving(true);
    setActionError(null);
    setSavedHint(null);
    void saveProfile({
      measurements: formatMeasurements(form) || null,
    })
      .then((dto) => {
        queryClient.setQueryData(queryKeys.profile, dto);
        setDraft(null);
        setSavedHint("Saved.");
      })
      .catch((cause: unknown) => {
        setActionError(
          cause instanceof Error ? cause.message : "Could not save clothing sizes.",
        );
      })
      .finally(() => setSaving(false));
  };

  if (form === null) {
    return <LoadingCenter />;
  }

  return (
    <SettingsForm
      footer={
        <SettingsFormText tone="secondary">
          Pearl reads these when it shops for clothes or checks a fit.
        </SettingsFormText>
      }
    >
      {error ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
      ) : null}

      <SettingsSection title="Clothing sizes">
        <SettingsField
          label="Shirt"
          onChangeText={(shirt) => setSize("shirt", shirt)}
          placeholder="M"
          value={form.shirt}
        />
        <SettingsField
          label="Pants"
          onChangeText={(pants) => setSize("pants", pants)}
          placeholder="32×32"
          value={form.pants}
        />
        <SettingsField
          label="Dress"
          onChangeText={(dress) => setSize("dress", dress)}
          placeholder="6"
          value={form.dress}
        />
        <SettingsField
          label="Jacket"
          onChangeText={(jacket) => setSize("jacket", jacket)}
          placeholder="M"
          value={form.jacket}
        />
        <SettingsField
          label="Shoe"
          onChangeText={(shoe) => setSize("shoe", shoe)}
          placeholder="10 US"
          value={form.shoe}
        />
        <SettingsField
          label="Other sizes"
          multiline
          onChangeText={(notes) => setSize("notes", notes)}
          placeholder="Hat, ring, sleeve"
          value={form.notes}
        />
      </SettingsSection>

      <SettingsSection>
        <SettingsButton
          disabled={saving}
          label={saving ? "Saving…" : "Save"}
          onPress={onSave}
        />
      </SettingsSection>

      {savedHint ? (
        <SettingsFormText tone="secondary">{savedHint}</SettingsFormText>
      ) : null}
    </SettingsForm>
  );
}
