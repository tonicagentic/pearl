import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { CheckIcon, SearchIcon } from "@/components/ui/icons";

import { PluginLogo } from "@/components/settings/plugin-logo";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PillChip } from "@/components/ui/pill-chip";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import { SearchField } from "@/components/ui/text-field";
import type { AppleSyncStatusResponse } from "@/src/apple-sync";
import type {
  ConnectionGrantSummary,
  ConnectionId,
} from "@/src/connections-client";
import { GMAIL_ENABLED } from "@/src/feature-flags";
import type {
  VaultCredentialStatus,
  VaultProviderId,
} from "../../../lib/connections/credential-providers";
import {
  ACCOUNT_PLUGINS,
  BUILTIN_PLUGINS,
  CREDENTIAL_PLUGINS,
  type ConnectablePluginEntry,
  type PluginMarkId,
  type ResolvedPlugin,
} from "../../../lib/plugins/catalog";

type BrowserCategoryId =
  | "all"
  | "email"
  | "calendar"
  | "docs"
  | "commerce"
  | "developer"
  | "media";

type BrowserGroup = {
  readonly id: Exclude<BrowserCategoryId, "all">;
  readonly title: string;
  readonly chipLabel: string;
  readonly ids: readonly string[];
};

const BROWSER_GROUPS: readonly BrowserGroup[] = [
  {
    id: "email",
    title: "Email & chat",
    chipLabel: "Email & chat",
    ids: ["gmail", "outlook", "icloud-mail", "slack", "resend"],
  },
  {
    id: "calendar",
    title: "Calendar & contacts",
    chipLabel: "Calendar",
    ids: [
      "calendar",
      "icloud-calendar",
      "apple-reminders",
      "google-contacts",
      "icloud-contacts",
      "luma",
    ],
  },
  {
    id: "docs",
    title: "Docs & storage",
    chipLabel: "Docs & storage",
    ids: ["drive", "docs", "slides", "sheets", "notion", "figma", "docusign"],
  },
  {
    id: "commerce",
    title: "Finance & commerce",
    chipLabel: "Finance",
    ids: ["stripe", "brex", "shopify"],
  },
  {
    id: "developer",
    title: "Developer",
    chipLabel: "Developer",
    ids: [
      "github",
      "vercel",
      "expo",
      "neon",
      "betterstack",
      "sentry",
      "posthog",
      "google-cloud",
      "apple-developer",
    ],
  },
  {
    id: "media",
    title: "Research & media",
    chipLabel: "Research & media",
    ids: ["openalex", "typefully", "ticketmaster", "apple-music"],
  },
];

const ALL_BROWSEABLE_PLUGINS: readonly ResolvedPlugin[] = [
  ...ACCOUNT_PLUGINS,
  ...CREDENTIAL_PLUGINS,
  ...BUILTIN_PLUGINS.filter((p) => p.id === "openalex"),
];

const PLUGIN_BY_ID = new Map<string, ResolvedPlugin>(
  ALL_BROWSEABLE_PLUGINS.map((plugin) => [plugin.id, plugin]),
);

function isPluginConnected(
  plugin: ResolvedPlugin,
  grantsById: ReadonlyMap<ConnectionId, ConnectionGrantSummary>,
  credentialsById: ReadonlyMap<VaultProviderId, VaultCredentialStatus>,
  appleSync: AppleSyncStatusResponse | null,
): boolean {
  if (plugin.kind === "account") {
    return grantsById.get(plugin.connectionId)?.status === "connected";
  }
  if (plugin.kind === "credential") {
    if (plugin.id === "icloud-calendar") {
      return Boolean(appleSync?.sources?.calendar?.enabled);
    }
    if (plugin.id === "apple-reminders") {
      return Boolean(appleSync?.sources?.reminders?.enabled);
    }
    if (plugin.id === "icloud-contacts") {
      return Boolean(appleSync?.sources?.contacts?.enabled);
    }
    return (
      credentialsById.get(plugin.id as VaultProviderId)?.status === "connected"
    );
  }
  return false;
}

/**
 * Searchable bottom-sheet drawer for browsing and adding account, credential,
 * and Apple sync connections.
 */
export function ConnectionsBrowserSheet({
  open,
  onClose,
  grantsById,
  credentialsById,
  appleSync,
  connectingId,
  userCode,
  error,
  onConnect,
  onInspect,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly grantsById: ReadonlyMap<ConnectionId, ConnectionGrantSummary>;
  readonly credentialsById: ReadonlyMap<VaultProviderId, VaultCredentialStatus>;
  readonly appleSync: AppleSyncStatusResponse | null;
  readonly connectingId: ConnectionId | null;
  readonly userCode: string | null;
  readonly error: string | null;
  readonly onConnect: (plugin: ConnectablePluginEntry) => void;
  readonly onInspect: (plugin: ResolvedPlugin) => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<BrowserCategoryId>("all");

  useEffect(() => {
    if (!open) {
      setQuery("");
      setCategory("all");
    }
  }, [open]);

  const normalizedQuery = query.trim().toLowerCase();

  const visibleGroups = useMemo(() => {
    return BROWSER_GROUPS.map((group) => {
      const items = group.ids
        .map((id) => PLUGIN_BY_ID.get(id))
        .filter((plugin): plugin is ResolvedPlugin => {
          if (!plugin) return false;
          if (!GMAIL_ENABLED && plugin.id === "gmail") return false;
          if (
            plugin.kind === "credential" &&
            plugin.id !== "icloud-calendar" &&
            plugin.id !== "apple-reminders" &&
            plugin.id !== "icloud-contacts"
          ) {
            const cred = credentialsById.get(plugin.id as VaultProviderId);
            if (cred?.status === "unavailable") return false;
          }
          return true;
        });
      return { ...group, items };
    }).filter((group) => group.items.length > 0);
  }, [credentialsById]);

  const filteredGroups = useMemo(() => {
    return visibleGroups
      .filter((group) => category === "all" || group.id === category)
      .map((group) => {
        if (!normalizedQuery) return group;
        const items = group.items.filter((plugin) => {
          const haystack =
            `${plugin.label} ${plugin.detail} ${plugin.description} ${group.title}`.toLowerCase();
          return haystack.includes(normalizedQuery);
        });
        return { ...group, items };
      })
      .filter((group) => group.items.length > 0);
  }, [visibleGroups, category, normalizedQuery]);

  const flatMatches = useMemo(
    () => filteredGroups.flatMap((group) => group.items),
    [filteredGroups],
  );

  const showGrouped = category === "all" && normalizedQuery.length === 0;

  return (
    <PlatformSheet
      open={open}
      onClose={onClose}
      title="Add connection"
      snapPoints={["full"]}
      headerBottom={
        <View className="gap-2.5 pb-3 pt-1">
          <View className="px-4">
            <SearchField
              value={query}
              onChangeText={setQuery}
              placeholder="Search connections"
              returnKeyType="search"
            />
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}
          >
            <PillChip
              label="All"
              variant="settings"
              selected={category === "all"}
              onPress={() => setCategory("all")}
            />
            {visibleGroups.map((group) => (
              <PillChip
                key={group.id}
                label={group.chipLabel}
                variant="settings"
                selected={category === group.id}
                onPress={() => setCategory(group.id)}
              />
            ))}
          </ScrollView>
        </View>
      }
    >
      <View className="gap-4 pb-6 pt-1">
        {error ? (
          <Text
            accessibilityRole="alert"
            variant="secondary"
            tone="destructive"
            className="px-1"
          >
            {error}
          </Text>
        ) : null}

        {userCode ? (
          <SettingsCard>
            <View className="gap-1 px-4 py-3">
              <Text variant="label" weight="semibold" selectable>
                Code: {userCode}
              </Text>
              <Text variant="caption" tone="muted">
                Enter this code on the authorization page if prompted.
              </Text>
            </View>
          </SettingsCard>
        ) : null}

        {flatMatches.length === 0 ? (
          <SettingsCard>
            <View className="items-center gap-2 px-6 py-8">
              <View className="size-10 items-center justify-center rounded-full bg-muted">
                <Icon
                  as={SearchIcon}
                  className="size-5 text-muted-foreground"
                />
              </View>
              <Text variant="body" weight="medium" className="text-center">
                No matching connections
              </Text>
              <Text variant="secondary" tone="muted" className="text-center">
                Try a different search term or category.
              </Text>
            </View>
          </SettingsCard>
        ) : showGrouped ? (
          filteredGroups.map((group) => (
            <Section key={group.id} title={group.title}>
              {group.items.map((plugin, index) => (
                <BrowserRow
                  key={plugin.id}
                  plugin={plugin}
                  connected={isPluginConnected(
                    plugin,
                    grantsById,
                    credentialsById,
                    appleSync,
                  )}
                  unavailable={
                    plugin.kind === "account" &&
                    grantsById.get(plugin.connectionId)?.status ===
                      "unavailable"
                  }
                  connecting={
                    plugin.kind === "account" &&
                    connectingId === plugin.connectionId
                  }
                  disabled={connectingId !== null}
                  showSeparator={index < group.items.length - 1}
                  onConnect={() => {
                    if (plugin.kind === "account") {
                      onConnect(plugin);
                    } else {
                      onInspect(plugin);
                    }
                  }}
                  onInspect={() => onInspect(plugin)}
                />
              ))}
            </Section>
          ))
        ) : (
          <SettingsCard>
            {flatMatches.map((plugin, index) => (
              <BrowserRow
                key={plugin.id}
                plugin={plugin}
                connected={isPluginConnected(
                  plugin,
                  grantsById,
                  credentialsById,
                  appleSync,
                )}
                unavailable={
                  plugin.kind === "account" &&
                  grantsById.get(plugin.connectionId)?.status === "unavailable"
                }
                connecting={
                  plugin.kind === "account" &&
                  connectingId === plugin.connectionId
                }
                disabled={connectingId !== null}
                showSeparator={index < flatMatches.length - 1}
                onConnect={() => {
                  if (plugin.kind === "account") {
                    onConnect(plugin);
                  } else {
                    onInspect(plugin);
                  }
                }}
                onInspect={() => onInspect(plugin)}
              />
            ))}
          </SettingsCard>
        )}
      </View>
    </PlatformSheet>
  );
}

function BrowserRow({
  plugin,
  connected,
  unavailable,
  connecting,
  disabled,
  showSeparator,
  onConnect,
  onInspect,
}: {
  readonly plugin: ResolvedPlugin;
  readonly connected: boolean;
  readonly unavailable?: boolean;
  readonly connecting: boolean;
  readonly disabled: boolean;
  readonly showSeparator: boolean;
  readonly onConnect: () => void;
  readonly onInspect: () => void;
}) {
  const isBuiltin = plugin.kind === "builtin";
  const isCredential = plugin.kind === "credential";

  return (
    <View>
      <View className="flex-row items-center gap-3 px-4 py-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${plugin.label}. ${plugin.detail}`}
          onPress={onInspect}
          className="min-h-11 min-w-0 flex-1 flex-row items-center gap-3 active:opacity-75"
        >
        <PluginLogo id={plugin.id as PluginMarkId} size={38} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="detail" weight="medium">
            {plugin.label}
          </Text>
          <Text variant="secondary" tone="muted">
            {plugin.detail}
          </Text>
        </View>
        </Pressable>
        {isBuiltin ? (
          <View className="flex-row items-center gap-1 rounded-full bg-muted px-2.5 py-1">
            <Icon as={CheckIcon} className="size-3.5 text-emerald-600" />
            <Text variant="caption" weight="medium" tone="muted">
              Built-in
            </Text>
          </View>
        ) : connected ? (
          <View className="flex-row items-center gap-1 rounded-full bg-muted px-2.5 py-1">
            <Icon as={CheckIcon} className="size-3.5 text-emerald-600" />
            <Text variant="caption" weight="medium" tone="muted">
              Connected
            </Text>
          </View>
        ) : unavailable ? (
          <Text
            variant="caption"
            tone="muted"
            className="max-w-[42%] text-right"
            accessibilityLabel={`${plugin.label} unavailable`}
          >
            Unavailable
          </Text>
        ) : (
          <Button
            size="sm"
            accessibilityLabel={`${isCredential ? "Set up" : "Connect"} ${plugin.label}`}
            className="min-w-[96px] max-w-[42%] self-center"
            label={isCredential ? "Set up" : "Connect"}
            loading={connecting}
            loadingLabel="Opening…"
            disabled={disabled}
            onPress={onConnect}
          />
        )}
      </View>
      {showSeparator ? (
        <View
          className="ml-16 bg-border"
          style={{ height: StyleSheet.hairlineWidth }}
        />
      ) : null}
    </View>
  );
}
