import { useMemo, useState } from "react";
import { useProfileEditor } from "@/components/settings/use-profile-editor";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsSection,
} from "@/components/ui/settings-form";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import {
  formatMeasurements,
  parseMeasurements,
  type MeasurementParts,
} from "@/src/profile-physical";

/**
 * Profile → Shop. Clothing sizes are stored on the same profile
 * measurements Pearl already uses for fit.
 */
export function ShopScreen() {
  const { query, saving, savedHint, setSavedHint, save, loadError, error } = useProfileEditor();
  const [draft, setDraft] = useState<MeasurementParts | null>(null);

  const baseForm = useMemo<MeasurementParts | null>(() => {
    if (query.data !== undefined) {
      return parseMeasurements(query.data?.measurements);
    }
    return null;
  }, [query.data]);
  const form = draft ?? baseForm;

  const setSize = (key: keyof MeasurementParts, value: string) => {
    const current = draft ?? baseForm;
    if (current) setDraft({ ...current, [key]: value });
    setSavedHint(null);
  };

  const onSave = () => {
    if (!form || saving) return;
    void save({ measurements: formatMeasurements(form) || null }, () => setDraft(null));
  };

  if (loadError) {
    return (
      <SettingsForm>
        <ErrorState
          title="Could not load clothing sizes"
          message={loadError ?? "Failed to load clothing sizes."}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      </SettingsForm>
    );
  }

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
