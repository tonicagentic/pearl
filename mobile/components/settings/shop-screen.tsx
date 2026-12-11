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
import {
  formatMeasurements,
  parseMeasurements,
  type MeasurementParts,
} from "@/src/profile-physical";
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

/**
 * Profile → Shop. Clothing sizes are stored on the same profile
 * measurements Pearl already uses for fit.
 */
export function ShopScreen() {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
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
    setActionError(null);
    setSavedHint(null);
    const payload: ProfileFormInput = {
      measurements: formatMeasurements(form) || null,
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
          cause instanceof Error ? cause.message : "Could not save clothing sizes.",
        );
      })
      .finally(() => setSaving(false));
  };

  if (query.isError && query.data === undefined) {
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
