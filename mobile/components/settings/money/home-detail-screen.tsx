import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsPicker,
  SettingsSection,
} from "@/components/ui/settings-form";
import { LoadingCenter } from "@/components/ui/loading-center";
import {
  fetchFinanceHome,
  patchFinanceHome,
  patchFinanceHomeLine,
  type FinanceHomeDetail,
} from "@/src/finances-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

const OCCUPANCY = [
  { value: "rent", label: "Rent" },
  { value: "own", label: "Own" },
  { value: "use", label: "Use" },
] as const;

export function MoneyHomeDetailScreen(props: { readonly homeId: string }) {
  return <MoneyHomeDetailScreenInner key={props.homeId} {...props} />;
}

function MoneyHomeDetailScreenInner({ homeId }: { readonly homeId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.financesHome(homeId),
    queryFn: () => fetchFinanceHome(homeId),
  });
  // Local edits; `null` means "use the loaded home".
  const [draft, setDraft] = useState<FinanceHomeDetail | null>(null);
  const home: FinanceHomeDetail | null = draft ?? query.data ?? null;
  const setHome = setDraft;
  const loading = query.isLoading;
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const error =
    actionError ??
    (query.error ? queryErrorMessage(query.error, "Could not load home.") : null);
  const [hint, setHint] = useState<string | null>(null);

  const applySaved = (saved: FinanceHomeDetail) => {
    queryClient.setQueryData(queryKeys.financesHome(homeId), saved);
    setDraft(null);
    void queryClient.invalidateQueries({
      queryKey: queryKeys.financesHomes,
      exact: true,
    });
  };

  const onSave = async () => {
    if (!home) return;
    setSaving(true);
    setActionError(null);
    setHint(null);
    try {
      applySaved(
        await patchFinanceHome(home.id, {
          name: home.name,
          occupancy: home.occupancy,
          addressLine1: home.addressLine1,
          addressLine2: home.addressLine2,
          city: home.city,
          region: home.region,
          postalCode: home.postalCode,
          estimatedValue: home.estimatedValue,
          notes: home.notes,
          isPrimary: home.isPrimary,
        }),
      );
      setHint("Saved.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const onSaveLine = async (lineId: string) => {
    if (!home) return;
    const line = home.lines.find((l) => l.id === lineId);
    if (!line) return;
    setSaving(true);
    setActionError(null);
    setHint(null);
    try {
      applySaved(
        await patchFinanceHomeLine(home.id, lineId, {
          name: line.name,
          provider: line.provider,
          amount: line.amount,
          cadence: line.cadence,
          nextDate: line.nextDate,
        }),
      );
      setHint("Line saved.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save line.");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !home) {
    return <LoadingCenter />;
  }

  if (!home) {
    return (
      <SettingsForm>
        <SettingsFormText tone="destructive">
          {error ?? "Home not found."}
        </SettingsFormText>
      </SettingsForm>
    );
  }

  return (
    <SettingsForm>
      <SettingsSection title="Home">
        <SettingsField
          label="Name"
          value={home.name}
          onChangeText={(value) => setHome({ ...home, name: value })}
        />
        <SettingsPicker
          label="Occupancy"
          selection={home.occupancy}
          optionItems={OCCUPANCY}
          onSelectionChange={(value) =>
            setHome({ ...home, occupancy: value })
          }
        />
        <SettingsField
          label="Address line 1"
          value={home.addressLine1 ?? ""}
          onChangeText={(value) =>
            setHome({ ...home, addressLine1: value || null })
          }
        />
        <SettingsField
          label="Address line 2"
          value={home.addressLine2 ?? ""}
          onChangeText={(value) =>
            setHome({ ...home, addressLine2: value || null })
          }
        />
        <SettingsField
          label="City"
          value={home.city ?? ""}
          onChangeText={(value) =>
            setHome({ ...home, city: value || null })
          }
        />
        <SettingsField
          label="Region"
          value={home.region ?? ""}
          onChangeText={(value) =>
            setHome({ ...home, region: value || null })
          }
        />
        <SettingsField
          label="Postal code"
          value={home.postalCode ?? ""}
          onChangeText={(value) =>
            setHome({ ...home, postalCode: value || null })
          }
        />
        <SettingsField
          label="Estimated value"
          value={
            home.estimatedValue != null ? String(home.estimatedValue) : ""
          }
          onChangeText={(value) =>
            setHome({
              ...home,
              estimatedValue: value.trim() === "" ? null : Number(value),
            })
          }
        />
        <SettingsPicker
          label="Primary home"
          selection={home.isPrimary ? "yes" : "no"}
          optionItems={[
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" },
          ]}
          onSelectionChange={(value) =>
            setHome({ ...home, isPrimary: value === "yes" })
          }
        />
        <SettingsField
          label="Notes"
          value={home.notes ?? ""}
          multiline
          onChangeText={(value) =>
            setHome({ ...home, notes: value || null })
          }
        />
      </SettingsSection>

      {error ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
      ) : null}
      {hint ? (
        <SettingsFormText tone="secondary">{hint}</SettingsFormText>
      ) : null}

      <SettingsSection>
        <SettingsButton
          disabled={saving}
          label={saving ? "Saving…" : "Save home"}
          onPress={() => void onSave()}
        />
      </SettingsSection>

      {home.lines.length === 0 ? (
        <SettingsSection title="Cost lines">
          <SettingsFormText tone="secondary">No lines yet.</SettingsFormText>
        </SettingsSection>
      ) : (
        home.lines.map((line) => (
          <SettingsSection key={line.id} title={line.kindLabel}>
            <SettingsField
              label="Name"
              value={line.name}
              onChangeText={(value) =>
                setHome({
                  ...home,
                  lines: home.lines.map((l) =>
                    l.id === line.id ? { ...l, name: value } : l,
                  ),
                })
              }
            />
            <SettingsField
              label="Provider"
              value={line.provider ?? ""}
              onChangeText={(value) =>
                setHome({
                  ...home,
                  lines: home.lines.map((l) =>
                    l.id === line.id
                      ? { ...l, provider: value || null }
                      : l,
                  ),
                })
              }
            />
            <SettingsField
              label="Amount"
              value={String(line.amount)}
              onChangeText={(value) =>
                setHome({
                  ...home,
                  lines: home.lines.map((l) =>
                    l.id === line.id
                      ? { ...l, amount: Number(value) || 0 }
                      : l,
                  ),
                })
              }
            />
            <SettingsButton
              disabled={saving}
              label="Save line"
              onPress={() => void onSaveLine(line.id)}
            />
          </SettingsSection>
        ))
      )}
    </SettingsForm>
  );
}
