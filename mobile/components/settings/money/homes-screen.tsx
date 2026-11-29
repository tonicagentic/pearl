import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsSection,
} from "@/components/settings/native";
import {
  createFinanceHome,
  fetchFinanceHomes,
  type FinanceHomeListItem,
} from "@/src/finances-client";

export function MoneyHomesScreen() {
  const router = useRouter();
  const [homes, setHomes] = useState<FinanceHomeListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchFinanceHomes();
      setHomes(res.homes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load homes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const home = await createFinanceHome({ name: name.trim() });
      setName("");
      router.push(`/settings/money/homes/${home.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create home.");
    } finally {
      setBusy(false);
    }
  };

  if (loading && homes.length === 0) {
    return <ActivityIndicator accessibilityLabel="Loading homes" />;
  }

  return (
    <SettingsForm>
      <SettingsSection title="Add">
        <SettingsField
          label="Name"
          value={name}
          placeholder="New home name"
          onChangeText={setName}
        />
      </SettingsSection>
      <SettingsSection>
        <SettingsButton
          disabled={busy || !name.trim()}
          label={busy ? "Adding…" : "Add home"}
          onPress={() => void onCreate()}
        />
      </SettingsSection>

      {error ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
      ) : null}

      <SettingsSection title="Homes">
        {homes.length === 0 ? (
          <SettingsFormText tone="secondary">No homes yet.</SettingsFormText>
        ) : (
          homes.map((h) => (
            <SettingsButton
              key={h.id}
              variant="plain"
              label={
                h.isPrimary
                  ? `${h.name} · Primary`
                  : h.locality
                    ? `${h.name} · ${h.locality}`
                    : h.name
              }
              onPress={() => router.push(`/settings/money/homes/${h.id}`)}
            />
          ))
        )}
      </SettingsSection>
    </SettingsForm>
  );
}
