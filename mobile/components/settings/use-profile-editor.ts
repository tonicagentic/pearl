import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { profileDiff } from "@/lib/profile/validation";
import { useNetworkStatus } from "@/src/network-status";
import { isRetryableMutationError, useOfflineSyncStatus } from "@/src/offline-mutation-queue";
import { hasPendingCore } from "@/src/offline/actions";
import { readProfile } from "@/src/offline/settings";
import { currentStore, transaction } from "@/src/offline/store";
import { saveProfile, type ProfileDto, type ProfileFormInput } from "@/src/profile-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

const emptyProfile: ProfileDto = {
  displayName: null, birthdate: null, ageYears: null, nationality: null, height: null,
  eyeColor: null, hairColor: null, skinTone: null, weight: null, build: null,
  gender: null, measurements: null, healthNotes: null, primaryResidence: null,
  additionalHomes: null, planPreferences: null, updatedAt: null,
};

/** The three forms share a single profile document and the core patch queue. */
export function useProfileEditor() {
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  // Chat can update Profile between visits, inside the normal query stale time.
  const query = useQuery({ queryKey: queryKeys.profile, queryFn: readProfile, staleTime: 0 });
  const baseline = useRef<ProfileDto | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [savedHint, setSavedHint] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const loadError = query.data !== undefined ? null
    : offline ? "Reconnect to download your profile before editing."
    : query.isError ? queryErrorMessage(query.error, "Could not load profile.") : null;

  const beginEdit = () => {
    if (baseline.current === undefined) baseline.current = query.data;
    setSavedHint(null);
  };

  const save = async (form: ProfileFormInput, done: () => void) => {
    if (saving || query.data === undefined) return;
    setSaving(true);
    setActionError(null);
    setSavedHint(null);
    const scope = currentStore();
    try {
      const { input: payload, expected } = profileDiff(
        baseline.current === undefined ? query.data : baseline.current, form,
      );
      if (!Object.keys(payload).length) {
        baseline.current = undefined;
        done();
        return;
      }
      if (!offline && !hasPendingCore("profile")) {
        try {
          const dto = await saveProfile(payload, expected);
          if (currentStore() !== scope) return;
          void client.cancelQueries({ queryKey: queryKeys.profile });
          client.setQueryData(queryKeys.profile, dto);
          baseline.current = undefined;
          done();
          setSavedHint("Saved.");
          return;
        } catch (cause) {
          if (!isRetryableMutationError(cause)) throw cause;
        }
      }
      if (!scope || currentStore() !== scope) throw new Error("Reconnect to save changes.");
      transaction(() => {
        enqueueMutation({ kind: "profile:update", payload, expected });
        void client.cancelQueries({ queryKey: queryKeys.profile });
        client.setQueryData<ProfileDto | null>(queryKeys.profile, (current) => ({
          ...(current ?? emptyProfile), ...payload, updatedAt: new Date().toISOString(),
        }));
      });
      baseline.current = undefined;
      done();
      setSavedHint("Saved on this device. Pending sync.");
    } catch (cause) {
      setActionError(queryErrorMessage(cause, "Could not save profile."));
    } finally {
      setSaving(false);
    }
  };

  return { query, saving, savedHint, beginEdit, save, loadError, error: actionError ?? loadError };
}
