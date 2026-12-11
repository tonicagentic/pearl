import { useState, useSyncExternalStore } from "react";

import {
  SettingsForm,
  SettingsFormText,
  SettingsPicker,
  SettingsSection,
} from "@/components/ui/settings-form";
import {
  getThemePreference,
  setThemePreference,
  subscribeThemePreference,
  THEME_PREFERENCE_OPTIONS,
  themePreferenceLabel,
  type ThemePreference,
} from "@/src/theme-preference";

/** Settings → Appearance. System / light / dark via Uniwind. */
export function AppearanceScreen() {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const preference = useSyncExternalStore(
    subscribeThemePreference,
    getThemePreference,
    getThemePreference,
  );

  const onSelect = (value: string) => {
    if (saving) return;
    if (value !== "system" && value !== "light" && value !== "dark") return;
    setSaving(true);
    setSaveError(null);
    void setThemePreference(value as ThemePreference)
      .catch(() => {
        setSaveError("Couldn't save this choice. Tap it again to retry.");
      })
      .finally(() => setSaving(false));
  };

  return (
    <SettingsForm
      footer={
        <SettingsFormText tone="secondary">
          System follows the device appearance. Light and Dark stay fixed until
          you change them here.
        </SettingsFormText>
      }
    >
      <SettingsSection title="Theme">
        <SettingsPicker
          label="Appearance"
          onSelectionChange={onSelect}
          optionItems={THEME_PREFERENCE_OPTIONS.map((option) => ({
            value: option.value,
            label: option.label,
          }))}
          selection={preference}
        />
        <SettingsFormText tone="secondary">
          {THEME_PREFERENCE_OPTIONS.find((option) => option.value === preference)
            ?.detail ?? themePreferenceLabel(preference)}
        </SettingsFormText>
      </SettingsSection>

      {saveError ? (
        <SettingsFormText tone="destructive">{saveError}</SettingsFormText>
      ) : null}
    </SettingsForm>
  );
}
