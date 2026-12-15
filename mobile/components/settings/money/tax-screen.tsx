import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsPicker,
  SettingsSection,
  SettingsSecureField,
} from "@/components/ui/settings-form";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { RetryBanner } from "@/components/ui/retry-banner";
import {
  fetchTaxProfile,
  putTaxProfile,
  type TaxProfile,
} from "@/src/finances-client";
import { requireStepUpAuth } from "@/src/biometric-lock";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

const FILING_OPTIONS = [
  { value: "single", label: "Single" },
  { value: "mfj", label: "Married filing jointly" },
  { value: "mfs", label: "Married filing separately" },
  { value: "hoh", label: "Head of household" },
] as const;

export function MoneyTaxScreen() {
  const queryClient = useQueryClient();
  const { offline, pending } = useFinanceState();
  const query = useQuery({
    queryKey: queryKeys.financesTaxProfile,
    queryFn: async () => (await fetchTaxProfile()).profile,
  });
  // Local edits; `null` means "use the loaded profile".
  const [draft, setDraft] = useState<TaxProfile | null>(null);
  const profile: TaxProfile | null = draft ?? query.data ?? null;
  const setProfile = setDraft;
  const loading = query.isLoading;
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const loadError = query.error
    ? queryErrorMessage(query.error, "Could not load profile.")
    : null;
  const [hint, setHint] = useState<string | null>(null);
  const [ssn, setSsn] = useState("");
  const [spouseSsn, setSpouseSsn] = useState("");

  const onSave = async () => {
    if (!profile) return;
    setSaving(true);
    setActionError(null);
    setHint(null);
    try {
      if (!profile.filingStatus || !/^[A-Z]{2}$/.test(profile.residentState)) {
        setActionError("Choose a filing status and enter a two-letter resident state.");
        return;
      }
      const updatingSsn =
        ssn.replace(/\D/g, "").length === 9 ||
        spouseSsn.replace(/\D/g, "").length === 9;
      if (updatingSsn) {
        if (offline || pending) throw new Error("Reconnect and finish syncing before changing a Social Security number.");
        const auth = await requireStepUpAuth(
          "Confirm saving Social Security Number",
        );
        if (!auth.ok) {
          if (auth.error) setActionError(auth.error);
          return;
        }
      }
      await putTaxProfile({
        filingStatus: profile.filingStatus,
        residentState: profile.residentState,
        legalName: profile.legalName,
        occupation: profile.occupation,
        addressLine1: profile.addressLine1,
        addressLine2: profile.addressLine2,
        city: profile.city,
        state: profile.state,
        zip: profile.zip,
        phone: profile.phone,
        spouseLegalName: profile.spouseLegalName,
        notes: profile.notes,
        ...(ssn.replace(/\D/g, "").length === 9 ? { ssn } : {}),
        ...(spouseSsn.replace(/\D/g, "").length === 9
          ? { spouseSsn }
          : {}),
      });
      setSsn("");
      setSpouseSsn("");
      setHint("Saved.");
      await invalidateFinanceQueries(queryClient);
      setDraft(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !profile) {
    return <LoadingCenter />;
  }

  if (!profile) {
    return (
      <SettingsForm>
        <ErrorState
          title="Could not load tax profile"
          message={loadError ?? "Tax profile unavailable."}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      </SettingsForm>
    );
  }

  return (
    <SettingsForm>
      <SettingsSection title="Filing">
        <SettingsFormText tone="secondary">
          Set your current profile here. Confirm each return’s filing status and residence in year setup.
        </SettingsFormText>
        <SettingsPicker
          label="Filing status"
          selection={profile.filingStatus}
          optionItems={FILING_OPTIONS}
          onSelectionChange={(value) =>
            setProfile({ ...profile, filingStatus: value })
          }
        />
        <SettingsField
          label="Resident state"
          placeholder="Two-letter code"
          value={profile.residentState}
          onChangeText={(value) =>
            setProfile({
              ...profile,
              residentState: value.toUpperCase().slice(0, 2),
            })
          }
        />
      </SettingsSection>

      <SettingsSection title="Identity">
        <SettingsField
          label="Legal name"
          value={profile.legalName ?? ""}
          onChangeText={(value) =>
            setProfile({ ...profile, legalName: value || null })
          }
        />
        <SettingsField
          label="Occupation"
          value={profile.occupation ?? ""}
          onChangeText={(value) =>
            setProfile({ ...profile, occupation: value || null })
          }
        />
        <SettingsField
          label="Address line 1"
          value={profile.addressLine1 ?? ""}
          onChangeText={(value) =>
            setProfile({ ...profile, addressLine1: value || null })
          }
        />
        <SettingsField
          label="Address line 2"
          value={profile.addressLine2 ?? ""}
          onChangeText={(value) =>
            setProfile({ ...profile, addressLine2: value || null })
          }
        />
        <SettingsField
          label="City"
          value={profile.city ?? ""}
          onChangeText={(value) =>
            setProfile({ ...profile, city: value || null })
          }
        />
        <SettingsField
          label="State"
          value={profile.state ?? ""}
          onChangeText={(value) =>
            setProfile({
              ...profile,
              state: value.toUpperCase().slice(0, 2) || null,
            })
          }
        />
        <SettingsField
          label="ZIP"
          value={profile.zip ?? ""}
          onChangeText={(value) =>
            setProfile({ ...profile, zip: value || null })
          }
        />
        <SettingsField
          label="Phone"
          value={profile.phone ?? ""}
          onChangeText={(value) =>
            setProfile({ ...profile, phone: value || null })
          }
        />
        <SettingsField
          label="Spouse legal name"
          value={profile.spouseLegalName ?? ""}
          onChangeText={(value) =>
            setProfile({ ...profile, spouseLegalName: value || null })
          }
        />
      </SettingsSection>

      <SettingsSection title="SSN">
        {profile.hasSsn && profile.ssnLast4 ? (
          <SettingsFormText tone="secondary">
            {`Current SSN ends in ${profile.ssnLast4}`}
          </SettingsFormText>
        ) : null}
        <SettingsSecureField
          label="SSN"
          value={ssn}
          placeholder="Enter to update"
          onChangeText={setSsn}
        />
        {profile.hasSpouseSsn && profile.spouseSsnLast4 ? (
          <SettingsFormText tone="secondary">
            {`Spouse SSN ends in ${profile.spouseSsnLast4}`}
          </SettingsFormText>
        ) : null}
        <SettingsSecureField
          label="Spouse SSN"
          value={spouseSsn}
          placeholder="Enter to update"
          onChangeText={setSpouseSsn}
        />
      </SettingsSection>

      <SettingsSection title="Notes">
        <SettingsField
          label="Notes"
          value={profile.notes ?? ""}
          multiline
          onChangeText={(value) =>
            setProfile({ ...profile, notes: value || null })
          }
        />
      </SettingsSection>

      {actionError ? (
        <SettingsFormText tone="destructive">{actionError}</SettingsFormText>
      ) : null}
      {loadError ? (
        <RetryBanner
          message={loadError}
          onPress={() => void query.refetch()}
        />
      ) : null}
      {hint ? (
        <SettingsFormText tone="secondary">{hint}</SettingsFormText>
      ) : null}

      <SettingsSection>
        <SettingsButton
          disabled={saving}
          label={saving ? "Saving…" : "Save tax profile"}
          onPress={() => void onSave()}
        />
      </SettingsSection>
    </SettingsForm>
  );
}
