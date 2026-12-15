import { useMemo, useState } from "react";
import { useProfileEditor } from "@/components/settings/use-profile-editor";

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
import {
  CABIN_OPTIONS,
  DEPTH_OPTIONS,
  formatPlanPreferences,
  HORIZON_OPTIONS,
  parsePlanPreferences,
  pickerValue,
  SEAT_OPTIONS,
  type PlanPreferenceParts,
} from "@/src/plan-preferences";

/**
 * Profile → Plan. Travel preferences live here with the other planning
 * settings Pearl reads when it writes a plan.
 */
export function PlanScreen() {
  const { query, saving, savedHint, setSavedHint, save, loadError, error } = useProfileEditor();
  const [draft, setDraft] = useState<PlanPreferenceParts | null>(null);

  const baseForm = useMemo<PlanPreferenceParts | null>(() => {
    if (query.data !== undefined) {
      return parsePlanPreferences(query.data?.planPreferences);
    }
    return null;
  }, [query.data]);
  const form = draft ?? baseForm;

  const setField = <K extends keyof PlanPreferenceParts>(
    key: K,
    value: PlanPreferenceParts[K],
  ) => {
    const current = draft ?? baseForm;
    if (current) setDraft({ ...current, [key]: value });
    setSavedHint(null);
  };

  const onSave = () => {
    if (!form || saving) return;
    void save({ planPreferences: formatPlanPreferences(form) || null }, () => setDraft(null));
  };

  if (loadError) {
    return (
      <SettingsForm>
        <ErrorState
          title="Could not load plan settings"
          message={loadError ?? "Failed to load plan settings."}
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
          Pearl reads these when it plans a trip or writes a plan for a
          project.
        </SettingsFormText>
      }
    >
      {error ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
      ) : null}

      <SettingsSection title="Travel">
        <SettingsField
          label="Home airport"
          onChangeText={(airport) => setField("airport", airport)}
          placeholder="SFO"
          value={form.airport}
        />
        <SettingsPicker
          label="Seat"
          onSelectionChange={(seat) => setField("seat", seat)}
          options={[...SEAT_OPTIONS]}
          selection={pickerValue(form.seat)}
        />
        <SettingsPicker
          label="Cabin"
          onSelectionChange={(cabin) => setField("cabin", cabin)}
          options={[...CABIN_OPTIONS]}
          selection={pickerValue(form.cabin)}
        />
        <SettingsField
          label="Airlines"
          onChangeText={(airlines) => setField("airlines", airlines)}
          placeholder="United, Alaska"
          value={form.airlines}
        />
        <SettingsField
          label="Hotels"
          onChangeText={(hotels) => setField("hotels", hotels)}
          placeholder="Quiet, walkable"
          value={form.hotels}
        />
      </SettingsSection>

      <SettingsSection title="How you plan">
        <SettingsPicker
          label="Horizon"
          onSelectionChange={(horizon) => setField("horizon", horizon)}
          options={[...HORIZON_OPTIONS]}
          selection={pickerValue(form.horizon)}
        />
        <SettingsPicker
          label="Written plan"
          onSelectionChange={(depth) => setField("depth", depth)}
          options={[...DEPTH_OPTIONS]}
          selection={pickerValue(form.depth)}
        />
        <SettingsField
          label="Notes"
          multiline
          onChangeText={(notes) => setField("notes", notes)}
          placeholder="How you like a plan to start"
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
