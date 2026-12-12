import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsSection,
} from "@/components/ui/settings-form";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { useNetworkStatus } from "@/src/network-status";
import {
  isRetryableMutationError,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
import {
  fetchProfile,
  saveProfile,
  type ProfileDto,
  type ProfileFormInput,
} from "@/src/profile-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

const OFFLINE_SAVED_HINT = "Saved offline — will sync when online.";

function mergeProfileCache(
  current: ProfileDto | null | undefined,
  patch: ProfileFormInput,
): ProfileDto {
  const base: ProfileDto = current ?? {
    displayName: null,
    birthdate: null,
    ageYears: null,
    nationality: null,
    height: null,
    eyeColor: null,
    hairColor: null,
    skinTone: null,
    weight: null,
    build: null,
    gender: null,
    measurements: null,
    healthNotes: null,
    primaryResidence: null,
    additionalHomes: null,
    planPreferences: null,
    updatedAt: null,
  };
  return {
    ...base,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
}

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
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const query = useQuery({
    queryKey: queryKeys.profile,
    queryFn: fetchProfile,
  });
  const [draft, setDraft] = useState<FormState | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedHint, setSavedHint] = useState<string | null>(null);

  const loadError =
    query.isError && query.data === undefined
      ? queryErrorMessage(query.error, "Failed to load profile.")
      : null;
  const error = actionError ?? loadError;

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
    setActionError(null);
    setSavedHint(null);
    const payload: ProfileFormInput = {
      displayName: form.displayName,
      birthdate: form.birthdate.trim() || null,
    };
    const previous = queryClient.getQueryData<ProfileDto | null>(
      queryKeys.profile,
    );
    queryClient.setQueryData<ProfileDto | null>(queryKeys.profile, (current) =>
      mergeProfileCache(current, payload),
    );

    if (offline) {
      enqueueMutation({ kind: "profile:update", payload });
      setDraft(null);
      setSavedHint(OFFLINE_SAVED_HINT);
      return;
    }

    setSaving(true);
    void saveProfile(payload)
      .then((dto) => {
        queryClient.setQueryData(queryKeys.profile, dto);
        setDraft(null);
        setSavedHint("Saved.");
      })
      .catch((cause: unknown) => {
        if (isRetryableMutationError(cause)) {
          enqueueMutation({ kind: "profile:update", payload });
          setDraft(null);
          setSavedHint(OFFLINE_SAVED_HINT);
          return;
        }
        if (previous !== undefined) {
          queryClient.setQueryData(queryKeys.profile, previous);
        }
        setActionError(
          cause instanceof Error ? cause.message : "Could not save profile.",
        );
      })
      .finally(() => setSaving(false));
  };

  if (query.isError && query.data === undefined) {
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
    </SettingsForm>
  );
}
