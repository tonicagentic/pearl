import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useFocusEffect } from "expo-router";

import {
  SettingsForm,
  SettingsFormText,
  SettingsPicker,
  SettingsSection,
} from "@/components/ui/settings-form";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Text } from "@/components/ui/text";
import {
  BROWSER_TIMEOUT_MINUTES,
  CODER_TIMEOUT_MINUTES,
  SANDBOX_VCPU_OPTIONS,
  fetchSandboxSettings,
  updateSandboxSettings,
  type SandboxSettings,
  type SandboxSettingsPatch,
} from "@/src/sandbox-settings-client";
import { AGENT_URL, getAuthCookie } from "@/src/eve-transport";

type SavedSite = {
  readonly id: string;
  readonly domain: string;
  readonly label: string;
};

function minutesLabel(minutes: number): string {
  return `${minutes} min`;
}

function vcpuLabel(vcpus: number): string {
  return `${vcpus} vCPU${vcpus === 1 ? "" : "s"}`;
}

/**
 * Computer Use sandbox settings. Lifetime and compute apply the next time a
 * browser or coder sandbox starts.
 */
export function ComputerUseScreen() {
  const [settings, setSettings] = useState<SandboxSettings | null>(null);
  const [sites, setSites] = useState<readonly SavedSite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const loadSeqRef = useRef(0);

  const loadSettings = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setRetrying(true);
    try {
      const next = await fetchSandboxSettings();
      if (loadSeqRef.current !== seq) return;
      setSettings(next);
      setError(null);
    } catch (cause) {
      if (loadSeqRef.current !== seq) return;
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not load sandbox settings.",
      );
    } finally {
      if (loadSeqRef.current === seq) setRetrying(false);
    }
  }, []);

  const loadSites = useCallback(async () => {
    try {
      const cookie = await getAuthCookie();
      const res = await fetch(`${AGENT_URL}/api/browser/site-sessions`, {
        headers: cookie ? { cookie } : undefined,
      });
      if (!res.ok) return;
      const data = (await res.json()) as { sites?: SavedSite[] };
      setSites(data.sites ?? []);
    } catch {
      // Non-fatal — sandbox settings still work.
    }
  }, []);

  const revokeSite = useCallback(async (id: string) => {
    try {
      const cookie = await getAuthCookie();
      await fetch(`${AGENT_URL}/api/browser/site-sessions/${id}`, {
        method: "DELETE",
        headers: cookie ? { cookie } : undefined,
      });
      setSites((prev) => prev.filter((s) => s.id !== id));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not revoke site login.",
      );
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadSettings();
      void loadSites();
      return () => {
        loadSeqRef.current += 1;
      };
    }, [loadSettings, loadSites]),
  );

  const save = async (patch: SandboxSettingsPatch) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setSettings(await updateSandboxSettings(patch));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save sandbox settings.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsForm
      footer={
        <SettingsFormText tone="secondary">
          These apply the next time a browser or coder sandbox starts. A sandbox
          that is already open keeps its current size until it is created again.
        </SettingsFormText>
      }
    >
      {error && settings != null ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
      ) : null}

      {settings == null && error == null ? (
        <LoadingCenter />
      ) : settings == null ? (
        <ErrorState
          title="Could not load sandbox settings"
          message={error ?? "Could not load sandbox settings."}
          onRetry={() => void loadSettings()}
          retrying={retrying}
        />
      ) : null}

      {settings ? (
        <>
          <SettingsSection title="Browser">
            <SettingsPicker
              label="Lifetime"
              onSelectionChange={(value) => {
                const minutes = BROWSER_TIMEOUT_MINUTES.find(
                  (item) => minutesLabel(item) === value,
                );
                if (
                  minutes == null ||
                  minutes === settings.browserTimeoutMinutes
                ) {
                  return;
                }
                void save({ browserTimeoutMinutes: minutes });
              }}
              options={BROWSER_TIMEOUT_MINUTES.map(minutesLabel)}
              selection={minutesLabel(settings.browserTimeoutMinutes)}
            />
            <SettingsPicker
              label="Compute"
              onSelectionChange={(value) => {
                const vcpus = SANDBOX_VCPU_OPTIONS.find(
                  (item) => vcpuLabel(item) === value,
                );
                if (vcpus == null || vcpus === settings.browserVcpus) return;
                void save({ browserVcpus: vcpus });
              }}
              options={SANDBOX_VCPU_OPTIONS.map(vcpuLabel)}
              selection={vcpuLabel(settings.browserVcpus)}
            />
          </SettingsSection>

          <SettingsSection title="Coder">
            <SettingsPicker
              label="Lifetime"
              onSelectionChange={(value) => {
                const minutes = CODER_TIMEOUT_MINUTES.find(
                  (item) => minutesLabel(item) === value,
                );
                if (
                  minutes == null ||
                  minutes === settings.coderTimeoutMinutes
                ) {
                  return;
                }
                void save({ coderTimeoutMinutes: minutes });
              }}
              options={CODER_TIMEOUT_MINUTES.map(minutesLabel)}
              selection={minutesLabel(settings.coderTimeoutMinutes)}
            />
            <SettingsPicker
              label="Compute"
              onSelectionChange={(value) => {
                const vcpus = SANDBOX_VCPU_OPTIONS.find(
                  (item) => vcpuLabel(item) === value,
                );
                if (vcpus == null || vcpus === settings.coderVcpus) return;
                void save({ coderVcpus: vcpus });
              }}
              options={SANDBOX_VCPU_OPTIONS.map(vcpuLabel)}
              selection={vcpuLabel(settings.coderVcpus)}
            />
          </SettingsSection>

          <SettingsSection title="Saved site logins">
            {sites.length === 0 ? (
              <SettingsFormText tone="secondary">
                No saved logins yet. Take over in the live browser, sign in, then
                save the session.
              </SettingsFormText>
            ) : (
              sites.map((site) => (
                <View
                  key={site.id}
                  className="flex-row items-center justify-between gap-3 py-2"
                >
                  <View className="min-w-0 flex-1">
                    <Text className="text-foreground text-sm font-medium">
                      {site.label}
                    </Text>
                    <Text className="text-muted-foreground text-xs">
                      {site.domain}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void revokeSite(site.id)}
                    className="min-h-11 justify-center px-2"
                  >
                    <Text className="text-destructive text-sm">Revoke</Text>
                  </Pressable>
                </View>
              ))
            )}
          </SettingsSection>
        </>
      ) : null}

      {busy ? (
        <ActivityIndicator accessibilityLabel="Saving computer use settings" />
      ) : null}
    </SettingsForm>
  );
}
