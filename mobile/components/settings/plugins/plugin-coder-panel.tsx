import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";

import { CoderToolsList } from "@/components/settings/code-section";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import {
  getConnections,
  type ConnectionStatus,
} from "@/src/connections-client";
import {
  fetchSandboxSettings,
  type SandboxSettings,
} from "@/src/sandbox-settings-client";

export function CoderSandbox() {
  const [settings, setSettings] = useState<SandboxSettings | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void fetchSandboxSettings()
        .then((next) => {
          if (!cancelled) setSettings(next);
        })
        .catch(() => {
          if (!cancelled) setSettings(null);
        });
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const lifetime = settings ? `${settings.coderTimeoutMinutes} min` : "…";
  const compute = settings
    ? `${settings.coderVcpus} vCPU${settings.coderVcpus === 1 ? "" : "s"}`
    : "…";

  return (
    <View className="gap-1.5">
      <Text variant="secondary" weight="medium" className="px-1">
        Sandboxes
      </Text>
      <Text variant="secondary" className="px-1">
        Coder checks out the repo in a Vercel Sandbox, runs the project there,
        and publishes a preview URL. The machine has Node, git, and pnpm. It
        does not include Chrome, Xcode, or Docker. It stops when its lifetime
        ends.
      </Text>
      <SettingsCard>
        <SandboxFact label="Lifetime" value={lifetime} showSeparator />
        <SandboxFact label="Compute" value={compute} showSeparator />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change sandbox settings in Computer Use"
          className="active:bg-muted/80"
          onPress={() => router.push("/settings/computer-use")}
        >
          <View className="min-h-[52px] flex-row items-center gap-3 px-4 py-3">
            <Text variant="label" className="min-w-0 flex-1">
              Computer Use
            </Text>
            <Text variant="body" tone="muted">
              Change
            </Text>
            <Text
              variant="title"
              tone="muted"
              weight="light"
              className="opacity-40"
            >
              ›
            </Text>
          </View>
        </Pressable>
      </SettingsCard>
    </View>
  );
}

export function SandboxFact({
  label,
  value,
  showSeparator,
}: {
  readonly label: string;
  readonly value: string;
  readonly showSeparator?: boolean;
}) {
  return (
    <View>
      <View className="min-h-[52px] flex-row items-center justify-between gap-3 px-4 py-3">
        <Text variant="label">{label}</Text>
        <Text variant="body" tone="muted">
          {value}
        </Text>
      </View>
      {showSeparator ? <View className="ml-4 h-px bg-border" /> : null}
    </View>
  );
}

export function CoderTools() {
  const [connections, setConnections] = useState<
    readonly ConnectionStatus[] | null
  >(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void getConnections()
        .then((next) => {
          if (!cancelled) setConnections(next);
        })
        .catch(() => {
          if (!cancelled) setConnections(null);
        });
      return () => {
        cancelled = true;
      };
    }, []),
  );

  return (
    <View className="gap-1.5">
      <Text variant="secondary" weight="medium" className="px-1">
        Accounts and tools
      </Text>
      <Text variant="secondary" className="px-1">
        GitHub, Vercel, and the other connections Coder uses.
      </Text>
      <SettingsCard>
        <CoderToolsList connections={connections} />
      </SettingsCard>
    </View>
  );
}

