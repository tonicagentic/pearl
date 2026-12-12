import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { CheckIcon, SearchIcon } from "lucide-react-native";

import { PluginLogo } from "@/components/settings/plugin-logo";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PillChip } from "@/components/ui/pill-chip";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import { SearchField } from "@/components/ui/text-field";
import type {
  ConnectionGrantSummary,
  ConnectionId,
} from "@/src/connections-client";
import { GMAIL_ENABLED } from "@/src/feature-flags";
import {
  ACCOUNT_PLUGINS,
  type ConnectablePluginEntry,
  type PluginMarkId,
} from "../../../lib/plugins/catalog";

type BrowserCategoryId = "all" | "email" | "calendar" | "storage" | "developer";

type BrowserGroup = {
  readonly id: Exclude<BrowserCategoryId, "all">;
  readonly title: string;
  readonly chipLabel: string;
  readonly ids: readonly ConnectionId[];
};

const BROWSER_GROUPS: readonly BrowserGroup[] = [
  {
    id: "email",
    title: "Email & chat",
    chipLabel: "Email & chat",
    ids: ["gmail", "outlook", "slack"],
  },
  {
    id: "calendar",
    title: "Calendar",
    chipLabel: "Calendar",
    ids: ["calendar"],
  },
  {
    id: "storage",
    title: "Storage",
    chipLabel: "Storage",
    ids: ["drive"],
  },
  {
    id: "developer",
    title: "Developer",
    chipLabel: "Developer",
    ids: ["github", "vercel", "expo", "neon", "betterstack"],
  },
];

const PLUGIN_BY_ID = new Map<ConnectionId, ConnectablePluginEntry>(
  ACCOUNT_PLUGINS.map((plugin) => [plugin.connectionId, plugin]),
);

/**
 * Searchable bottom-sheet drawer for browsing and adding account connections.
 */
export function ConnectionsBrowserSheet({
  open,
  onClose,
  grantsById,
  connectingId,
  userCode,
  error,
  onConnect,
  onInspect,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly grantsById: ReadonlyMap<ConnectionId, ConnectionGrantSummary>;
  readonly connectingId: ConnectionId | null;
  readonly userCode: string | null;
  readonly error: string | null;
  readonly onConnect: (plugin: ConnectablePluginEntry) => void;
  readonly onInspect: (plugin: ConnectablePluginEntry) => void;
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
    return BROWSER_GROUPS.filter((group) => GMAIL_ENABLED || group.id !== "email")
      .map((group) => {
        const items = group.ids
          .map((id) => PLUGIN_BY_ID.get(id))
          .filter((plugin): plugin is ConnectablePluginEntry => {
            if (!plugin) return false;
            const grant = grantsById.get(plugin.connectionId);
            if (grant?.status === "unavailable") return false;
            return true;
          });
        return { ...group, items };
      })
      .filter((group) => group.items.length > 0);
  }, [grantsById]);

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
                  grant={grantsById.get(plugin.connectionId)}
                  connecting={connectingId === plugin.connectionId}
                  disabled={connectingId !== null}
                  showSeparator={index < group.items.length - 1}
                  onConnect={() => onConnect(plugin)}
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
                grant={grantsById.get(plugin.connectionId)}
                connecting={connectingId === plugin.connectionId}
                disabled={connectingId !== null}
                showSeparator={index < flatMatches.length - 1}
                onConnect={() => onConnect(plugin)}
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
  grant,
  connecting,
  disabled,
  showSeparator,
  onConnect,
  onInspect,
}: {
  readonly plugin: ConnectablePluginEntry;
  readonly grant: ConnectionGrantSummary | undefined;
  readonly connecting: boolean;
  readonly disabled: boolean;
  readonly showSeparator: boolean;
  readonly onConnect: () => void;
  readonly onInspect: () => void;
}) {
  const connected = grant?.status === "connected";

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${plugin.label}. ${plugin.detail}`}
        onPress={onInspect}
        className="flex-row items-center gap-3 px-4 py-3 active:bg-muted/50"
      >
        <PluginLogo id={plugin.id as PluginMarkId} size={38} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="label" weight="medium" numberOfLines={1}>
            {plugin.label}
          </Text>
          <Text variant="secondary" tone="muted" numberOfLines={2}>
            {plugin.detail}
          </Text>
        </View>
        {connected ? (
          <View className="flex-row items-center gap-1 rounded-full bg-muted px-2.5 py-1">
            <Icon as={CheckIcon} className="size-3.5 text-emerald-600" />
            <Text variant="caption" weight="medium" tone="muted">
              Connected
            </Text>
          </View>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            label="Connect"
            loading={connecting}
            loadingLabel="Opening…"
            disabled={disabled}
            onPress={(event) => {
              event.stopPropagation();
              onConnect();
            }}
          />
        )}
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
