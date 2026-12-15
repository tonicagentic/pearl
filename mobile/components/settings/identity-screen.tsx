import { useMemo, useState } from "react";
import { router } from "expo-router";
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
import type { ProfileDto } from "@/src/profile-client";

type FormState = {
  displayName: string;
  birthdate: string;
};

function fromDto(dto: ProfileDto | null): FormState {
  return {
    displayName: dto?.displayName ?? "",
    birthdate: dto?.birthdate ?? "",
  };
}

/**
 * Mobile identity editor: display name and birthdate.
 * Mirrors web Settings → Identity over `/api/profile`.
 */
export function IdentityScreen() {
  const { query, saving, savedHint, setSavedHint, save, loadError, error } = useProfileEditor();
  const [draft, setDraft] = useState<FormState | null>(null);

  const baseForm = useMemo<FormState | null>(() => {
    if (query.data !== undefined) return fromDto(query.data);
    return null;
  }, [query.data]);
  const form = draft ?? baseForm;

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    const current = draft ?? baseForm;
    if (current) setDraft({ ...current, [key]: value });
    setSavedHint(null);
  };

  const onSave = () => {
    if (!form || saving) return;
    void save({
      displayName: form.displayName,
      birthdate: form.birthdate.trim() || null,
    }, () => setDraft(null));
  };

  if (loadError) {
    return (
      <SettingsForm>
        <ErrorState
          title="Could not load profile"
          message={loadError ?? "Failed to load profile."}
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
          Pearl uses your display name and birthday when personal context
          matters. Free-form memories stay separate.
        </SettingsFormText>
      }
    >
      {error ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
      ) : null}

      <SettingsSection title="About you">
        <SettingsField
          label="Display name"
          onChangeText={(value) => setField("displayName", value)}
          value={form.displayName}
        />
        <SettingsField
          label="Birthday"
          onChangeText={(value) => setField("birthdate", value)}
          placeholder="YYYY-MM-DD (e.g. 1990-01-15)"
          value={form.birthdate}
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
      <SettingsSection title="Preferences">
        <SettingsButton label="Travel and planning" onPress={() => router.push("/settings/plan")} />
        <SettingsButton label="Clothing sizes" onPress={() => router.push("/settings/shop")} />
      </SettingsSection>
    </SettingsForm>
  );
}
