import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import * as Linking from "expo-linking";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRightIcon } from "@/components/ui/icons";

import { ConnectionsBrowserSheet } from "@/components/settings/connections-browser-sheet";
import { PluginLogo } from "@/components/settings/plugin-logo";
import { effectiveMissingScopes } from "@/components/settings/plugins/plugin-connection-panel";
import { validatedHttpsUrl } from "@/components/settings/plugins/plugin-helpers";
import { useSettingsModalChromeOptional } from "@/components/settings/settings-modal-chrome";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { useOAuthReturnRefresh } from "@/components/settings/use-oauth-return-refresh";
import { ErrorState } from "@/components/ui/error-state";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import { SearchField } from "@/components/ui/text-field";
import { fetchAppleSyncStatus } from "@/src/apple-sync";
import { canStartConnectionAuthorization } from "../../../lib/connections/availability";
import {
  authorizeConnection,
  getConnectionGrants,
  type ConnectionGrantSummary,
  type ConnectionId,
} from "@/src/connections-client";
import { getCredentialConnections } from "@/src/credentials-client";
import { GMAIL_ENABLED } from "@/src/feature-flags";
import {
  authorizeGoogleAccount,
  GOOGLE_WORKSPACE_CONNECTION_IDS,
} from "@/src/google-accounts-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";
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

type ConnectedEntry = {
  readonly id: string;
  readonly markId: PluginMarkId;
  readonly label: string;
  readonly subtitle: string;
  readonly needsAttention?: boolean;
  readonly attentionText?: string;
  readonly route: string;
};

const ALL_AVAILABLE_PLUGINS: readonly ResolvedPlugin[] = [
  ...ACCOUNT_PLUGINS,
  ...CREDENTIAL_PLUGINS,
  ...BUILTIN_PLUGINS.filter((p) => p.id === "openalex"),
];

function accountSubtitleForGrant(grant: ConnectionGrantSummary): string {
  if (grant.github?.login) return `@${grant.github.login}`;
  if (grant.vercel?.username) {
    const teamCount = grant.vercel.teams.length;
    return teamCount > 0
      ? `${grant.vercel.username} · ${teamCount} ${teamCount === 1 ? "team" : "teams"}`
      : grant.vercel.username;
  }
  if (grant.accountLabel?.trim()) return grant.accountLabel.trim();
  return "Connected";
}

/**
 * Connections screen (Superlist / v0 pattern): inline search, Connected
 * accounts on top, and Available integrations directly below with 1-line
 * capability descriptions and direct Connect / Manage pills.
 */
export function PluginsScreen() {
  const chrome = useSettingsModalChromeOptional();
  const params = useLocalSearchParams<{ browse?: string }>();
  const queryClient = useQueryClient();

  const grantsQuery = useQuery({
    queryKey: queryKeys.connectionGrants,
    queryFn: getConnectionGrants,
  });

  const credentialsQuery = useQuery({
    queryKey: queryKeys.credentialConnections,
    queryFn: getCredentialConnections,
  });

  const appleSyncQuery = useQuery({
    queryKey: queryKeys.appleSyncStatus,
    queryFn: fetchAppleSyncStatus,
  });

  const grants = grantsQuery.data ?? null;
  const credentials = useMemo(() => credentialsQuery.data ?? [], [credentialsQuery.data]);
  const appleSync = appleSyncQuery.data ?? null;
  const loading = grantsQuery.isLoading;
  const refreshing =
    grantsQuery.isRefetching ||
    credentialsQuery.isRefetching ||
    appleSyncQuery.isRefetching;

  const [searchQuery, setSearchQuery] = useState("");
  const [browserOpen, setBrowserOpen] = useState(params.browse === "1");
  useEffect(() => {
    if (params.browse === "1") {
      setBrowserOpen(true);
    }
  }, [params.browse]);

  const [connectingId, setConnectingId] = useState<ConnectionId | null>(null);
  const [userCode, setUserCode] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const mounted = useRef(true);
  const waitingForReturn = useRef(false);

  const error =
    actionError ??
    (grantsQuery.error
      ? queryErrorMessage(grantsQuery.error, "Could not load connections.")
      : null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const openBrowser = useCallback(() => {
    setActionError(null);
    setBrowserOpen(true);
  }, []);

  useFocusEffect(
    useCallback(() => {
      chrome?.setHeaderAction({
        icon: "plus",
        accessibilityLabel: "Browse by category",
        testID: "e2e-add-connection",
        onPress: openBrowser,
      });
      return () => {
        chrome?.setHeaderAction(null);
      };
    }, [chrome, openBrowser]),
  );

  const refresh = useCallback(async () => {
    setActionError(null);
    await Promise.all([
      grantsQuery.refetch(),
      credentialsQuery.refetch(),
      appleSyncQuery.refetch(),
      queryClient.invalidateQueries({ queryKey: queryKeys.connections }),
    ]);
  }, [grantsQuery, credentialsQuery, appleSyncQuery, queryClient]);

  useOAuthReturnRefresh(waitingForReturn, refresh);

  const grantsById = useMemo(
    () =>
      new Map<ConnectionId, ConnectionGrantSummary>(
        (grants ?? []).map((item) => [item.id, item]),
      ),
    [grants],
  );

  const credentialsById = useMemo(
    () =>
      new Map<VaultProviderId, VaultCredentialStatus>(
        credentials.map((item) => [item.providerId, item]),
      ),
    [credentials],
  );

  const connectedEntries = useMemo<readonly ConnectedEntry[]>(() => {
    const entries: ConnectedEntry[] = [];

    for (const grant of grants ?? []) {
      if (grant.status !== "connected") continue;
      const needsScopes = effectiveMissingScopes(grant).length > 0;
      entries.push({
        id: grant.id,
        markId: grant.id as PluginMarkId,
        label: grant.label,
        subtitle: accountSubtitleForGrant(grant),
        needsAttention: needsScopes,
        attentionText: needsScopes ? "Permissions update available" : undefined,
        route: `/settings/plugins/${grant.id}`,
      });
    }

    for (const cred of credentials) {
      if (cred.status !== "connected") continue;
      entries.push({
        id: cred.providerId,
        markId: cred.providerId as PluginMarkId,
        label: cred.label,
        subtitle: cred.accountLabel?.trim() || "Connected",
        route: `/settings/plugins/${cred.providerId}`,
      });
    }

    if (appleSync?.sources?.calendar?.enabled) {
      const count = appleSync.sources.calendar.itemCount;
      entries.push({
        id: "icloud-calendar",
        markId: "icloud-calendar",
        label: "Apple Calendar",
        subtitle:
          count > 0
            ? `Synced · ${count} ${count === 1 ? "event" : "events"}`
            : "Synced on this iPhone",
        route: "/settings/plugins/icloud-calendar",
      });
    }

    if (appleSync?.sources?.reminders?.enabled) {
      const count = appleSync.sources.reminders.itemCount;
      entries.push({
        id: "apple-reminders",
        markId: "apple-reminders",
        label: "Apple Reminders",
        subtitle:
          count > 0
            ? `Synced · ${count} ${count === 1 ? "reminder" : "reminders"}`
            : "Synced on this iPhone",
        route: "/settings/plugins/apple-reminders",
      });
    }

    if (appleSync?.sources?.contacts?.enabled) {
      const count = appleSync.sources.contacts.itemCount;
      entries.push({
        id: "icloud-contacts",
        markId: "icloud-contacts",
        label: "Apple Contacts",
        subtitle:
          count > 0
            ? `Synced · ${count} ${count === 1 ? "contact" : "contacts"}`
            : "Synced on this iPhone",
        route: "/settings/plugins/icloud-contacts",
      });
    }

    return entries;
  }, [grants, credentials, appleSync]);

  const connectedIdSet = useMemo(
    () => new Set(connectedEntries.map((entry) => entry.id)),
    [connectedEntries],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredConnected = useMemo(() => {
    if (!normalizedQuery) return connectedEntries;
    return connectedEntries.filter(
      (entry) =>
        entry.label.toLowerCase().includes(normalizedQuery) ||
        entry.subtitle.toLowerCase().includes(normalizedQuery),
    );
  }, [connectedEntries, normalizedQuery]);

  const availablePlugins = useMemo(() => {
    return ALL_AVAILABLE_PLUGINS.filter((plugin) => {
      if (!GMAIL_ENABLED && plugin.id === "gmail") return false;
      if (connectedIdSet.has(plugin.id)) return false;
      if (
        plugin.kind === "account" &&
        connectedIdSet.has(plugin.connectionId)
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        plugin.label.toLowerCase().includes(normalizedQuery) ||
        plugin.detail.toLowerCase().includes(normalizedQuery) ||
        plugin.description.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [connectedIdSet, normalizedQuery]);

  const inspectPlugin = (plugin: ResolvedPlugin) => {
    setBrowserOpen(false);
    router.push(`/settings/plugins/${plugin.id}`);
  };

  const connectPlugin = async (plugin: ConnectablePluginEntry) => {
    if (connectingId) return;
    const grant = grantsById.get(plugin.connectionId);
    if (!canStartConnectionAuthorization(grant?.status)) {
      inspectPlugin(plugin);
      return;
    }
    setConnectingId(plugin.connectionId);
    setActionError(null);
    setUserCode(null);
    try {
      const result = GOOGLE_WORKSPACE_CONNECTION_IDS.has(plugin.connectionId)
        ? await authorizeGoogleAccount()
        : await authorizeConnection(plugin.connectionId);
      const url = validatedHttpsUrl(result.url);
      if (!url) {
        throw new Error("The authorization link is not a valid HTTPS URL.");
      }
      if (
        mounted.current &&
        typeof result.userCode === "string" &&
        result.userCode
      ) {
        setUserCode(result.userCode);
      }
      waitingForReturn.current = true;
      await Linking.openURL(url);
    } catch (cause) {
      waitingForReturn.current = false;
      if (mounted.current) {
        setActionError(
          cause instanceof Error
            ? cause.message
            : "Could not open authorization.",
        );
        void grantsQuery.refetch();
      }
    } finally {
      if (mounted.current) setConnectingId(null);
    }
  };

  return (
    <>
      <SheetScaffold refreshing={refreshing} onRefresh={() => void refresh()}>
        <SearchField
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search integrations"
          accessibilityLabel="Search integrations"
          returnKeyType="search"
        />

        {error && grants !== null ? (
          <Text
            accessibilityRole="alert"
            variant="secondary"
            tone="destructive"
            className="px-1"
          >
            {error}
          </Text>
        ) : null}

        {userCode && !browserOpen ? (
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

        {loading && grants === null ? (
          <LoadingCenter />
        ) : grants === null ? (
          <ErrorState
            compact
            title="Could not load connections"
            message={error ?? "Could not load connections."}
            onRetry={() => void refresh()}
            retrying={refreshing}
          />
        ) : (
          <>
            {filteredConnected.length > 0 ? (
              <Section title="Connected">
                {filteredConnected.map((entry, index) => (
                  <ConnectedRow
                    key={entry.id}
                    entry={entry}
                    showSeparator={index < filteredConnected.length - 1}
                    onPress={() => router.push(entry.route as never)}
                  />
                ))}
              </Section>
            ) : null}

            {availablePlugins.length > 0 ? (
              <Section title="Available integrations">
                {availablePlugins.map((plugin, index) => {
                  const isOAuth = plugin.kind === "account";
                  const grant = isOAuth
                    ? grantsById.get(plugin.connectionId)
                    : undefined;
                  const unavailable = grant?.status === "unavailable";
                  const busy =
                    isOAuth && connectingId === plugin.connectionId;
                  return (
                    <AvailableIntegrationRow
                      key={plugin.id}
                      plugin={plugin}
                      busy={busy}
                      unavailable={unavailable}
                      showSeparator={index < availablePlugins.length - 1}
                      onInspect={() => inspectPlugin(plugin)}
                      onConnect={() => {
                        if (isOAuth) {
                          void connectPlugin(plugin);
                        } else {
                          inspectPlugin(plugin);
                        }
                      }}
                    />
                  );
                })}
              </Section>
            ) : filteredConnected.length === 0 ? (
              <View className="items-center px-6 py-10">
                <Text variant="secondary" tone="muted" className="text-center">
                  {normalizedQuery ? `No integrations match “${searchQuery.trim()}”` : "No integrations available"}
                </Text>
              </View>
            ) : null}
          </>
        )}
      </SheetScaffold>

      <ConnectionsBrowserSheet
        open={browserOpen}
        onClose={() => setBrowserOpen(false)}
        grantsById={grantsById}
        credentialsById={credentialsById}
        appleSync={appleSync}
        connectingId={connectingId}
        userCode={userCode}
        error={actionError}
        onConnect={(plugin) => void connectPlugin(plugin)}
        onInspect={inspectPlugin}
      />
    </>
  );
}

function ConnectedRow({
  entry,
  showSeparator,
  onPress,
}: {
  readonly entry: ConnectedEntry;
  readonly showSeparator: boolean;
  readonly onPress: () => void;
}) {
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[entry.label, entry.subtitle, entry.attentionText].filter(Boolean).join(". ")}
        onPress={onPress}
        className="flex-row items-center gap-3 px-4 py-3.5 active:bg-muted/50"
      >
        <PluginLogo id={entry.markId} size={38} />
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-2">
            <Text variant="detail" weight="medium" className="shrink">
              {entry.label}
            </Text>
            <View
              className={`size-2 rounded-full ${
                entry.needsAttention ? "bg-amber-500" : "bg-emerald-500"
              }`}
            />
          </View>
          <Text variant="secondary" tone="muted">
            {entry.subtitle}
          </Text>
          {entry.attentionText ? (
            <Text variant="caption" className="text-amber-800 dark:text-amber-200">
              {entry.attentionText}
            </Text>
          ) : null}
        </View>
        <Icon as={ChevronRightIcon} size={16} className="text-muted-foreground" />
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

function AvailableIntegrationRow({
  plugin,
  busy,
  unavailable,
  showSeparator,
  onInspect,
  onConnect,
}: {
  readonly plugin: ResolvedPlugin;
  readonly busy: boolean;
  readonly unavailable?: boolean;
  readonly showSeparator: boolean;
  readonly onInspect: () => void;
  readonly onConnect: () => void;
}) {
  return (
    <View>
      <View className="flex-row items-center gap-3 px-4 py-3.5">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            unavailable
              ? `${plugin.label} is unavailable`
              : `Learn about ${plugin.label}`
          }
          onPress={onInspect}
          className="min-h-11 min-w-0 flex-1 flex-row items-center gap-3 active:opacity-75"
        >
          <PluginLogo id={plugin.id as PluginMarkId} size={38} />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text variant="detail" weight="medium">
              {plugin.label}
            </Text>
            <Text variant="secondary" tone="muted">
              {unavailable ? "Not configured for this app yet" : plugin.detail}
            </Text>
          </View>
        </Pressable>
        {unavailable ? (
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
            label="Connect"
            loadingLabel="Opening…"
            loading={busy}
            size="sm"
            accessibilityLabel={`Connect ${plugin.label}`}
            onPress={onConnect}
            className="min-w-[96px] max-w-[42%] self-center"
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
