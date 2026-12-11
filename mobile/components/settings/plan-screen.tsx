import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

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
 * Profile → Plan. Travel preferences live here with the other planning
 * settings Pearl reads when it writes a plan.
 */
export function PlanScreen() {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const query = useQuery({
    queryKey: queryKeys.profile,
    queryFn: fetchProfile,
  });
  const [draft, setDraft] = useState<PlanPreferenceParts | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedHint, setSavedHint] = useState<string | null>(null);

  const loadError =
    query.isError && query.data === undefined
      ? queryErrorMessage(query.error, "Failed to load plan settings.")
      : null;
  const error = actionError ?? loadError;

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
    setActionError(null);
    setSavedHint(null);
    const payload: ProfileFormInput = {
      planPreferences: formatPlanPreferences(form) || null,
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
          cause instanceof Error ? cause.message : "Could not save plan settings.",
        );
      })
      .finally(() => setSaving(false));
  };

  if (query.isError && query.data === undefined) {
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
