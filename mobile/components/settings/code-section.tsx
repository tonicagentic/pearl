import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { ChevronRightIcon } from "@/components/ui/icons";

import { PluginLogo } from "@/components/settings/plugin-logo";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import type { ConnectionStatus } from "@/src/connections-client";
import type { VaultCredentialStatus } from "../../../lib/connections/credential-providers";
import {
  PLUGIN_SECTIONS,
  isConnectablePlugin,
  isCredentialPlugin,
  pluginsForSection,
  type PluginCatalogEntry,
  type PluginMarkId,
  type ResolvedPlugin,
} from "../../../lib/plugins/catalog";

const CODE_SECTION_ID = "build";

function codingPlugins(): readonly ResolvedPlugin[] {
  const section = PLUGIN_SECTIONS.find((item) => item.id === CODE_SECTION_ID);
  return section ? pluginsForSection(section) : [];
}

/** GitHub, Vercel, and the other coding tools, nested under Coder. */
function coderToolPlugins(): readonly ResolvedPlugin[] {
  return codingPlugins().filter((plugin) => plugin.id !== "coder");
}

/**
 * Accounts and tools Coder uses. Rendered on the Coder screen.
 */
export function CoderToolsList({
  connections,
  credentials,
}: {
  readonly connections: readonly ConnectionStatus[] | null;
  readonly credentials?: readonly VaultCredentialStatus[] | null;
}) {
  const plugins = coderToolPlugins();
  const statusById = new Map(
    (connections ?? []).map((item) => [item.id, item] as const),
  );
  const credentialById = new Map(
    (credentials ?? []).map((item) => [item.providerId, item] as const),
  );

  return (
    <>
      {plugins.map((plugin, index) => {
        const status = statusForPlugin(plugin, statusById, credentialById);
        return (
          <CodePluginRow
            key={plugin.id}
            plugin={plugin}
            statusLabel={status.label}
            connected={status.connected}
            showSeparator={index < plugins.length - 1}
          />
        );
      })}
    </>
  );
}

function statusForPlugin(
  plugin: ResolvedPlugin,
  statusById: Map<string, ConnectionStatus>,
  credentialById: Map<string, VaultCredentialStatus>,
): { label: string; connected: boolean } {
  if (plugin.kind === "coming_soon") {
    return { label: "Soon", connected: false };
  }
  if (plugin.kind === "builtin") {
    return { label: "Ready", connected: true };
  }
  if (isCredentialPlugin(plugin)) {
    const cred = credentialById.get(plugin.id);
    if (!cred) return { label: "Connect", connected: false };
    return cred.status === "connected"
      ? { label: "Connected", connected: true }
      : { label: "Connect", connected: false };
  }
  if (!isConnectablePlugin(plugin)) {
    return { label: "…", connected: false };
  }
  const conn = statusById.get(plugin.connectionId);
  if (!conn) return { label: "…", connected: false };
  if (conn.status === "connected") {
    return {
      label: conn.accountLabel?.trim() || "Connected",
      connected: true,
    };
  }
  if (conn.status === "unavailable") {
    return { label: "Unavailable", connected: false };
  }
  return { label: "Connect", connected: false };
}

function CodePluginRow({
  plugin,
  statusLabel,
  connected,
  showSeparator,
}: {
  readonly plugin: ResolvedPlugin | PluginCatalogEntry;
  readonly statusLabel: string;
  readonly connected: boolean;
  readonly showSeparator?: boolean;
}) {
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${plugin.label}, ${statusLabel}`}
        onPress={() => router.push(`/settings/plugins/${plugin.id}`)}
        className="flex-row items-center gap-3 px-4 py-3 active:bg-muted/80"
      >
        <PluginLogo id={plugin.id as PluginMarkId} size={34} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text
            variant="body"
            weight="medium"
            numberOfLines={1}
            className="text-[15px] leading-[20px]"
          >
            {plugin.label}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {plugin.detail}
          </Text>
        </View>
        <View className="shrink-0 flex-row items-center gap-1">
          <Text
            variant="caption"
            weight="medium"
            numberOfLines={1}
            className={
              connected
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-muted-foreground"
            }
          >
            {statusLabel}
          </Text>
          <Icon
            as={ChevronRightIcon}
            className="text-muted-foreground/50 size-4"
          />
        </View>
      </Pressable>
      {showSeparator ? (
        <View
          className="ml-16 bg-border"
          style={{ height: StyleSheet.hairlineWidth }}
        />
      ) : null}
    </View>
  );
}
