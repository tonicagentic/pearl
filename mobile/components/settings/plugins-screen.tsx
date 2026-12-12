import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import * as Linking from "expo-linking";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRightIcon,
  PlugIcon,
  PlusIcon,
} from "lucide-react-native";

import { ConnectionsBrowserSheet } from "@/components/settings/connections-browser-sheet";
import { PluginLogo } from "@/components/settings/plugin-logo";
import { effectiveMissingScopes } from "@/components/settings/plugins/plugin-connection-panel";
import { validatedHttpsUrl } from "@/components/settings/plugins/plugin-helpers";
import { useSettingsModalChromeOptional } from "@/components/settings/settings-modal-chrome";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { useOAuthReturnRefresh } from "@/components/settings/use-oauth-return-refresh";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import { fetchAppleSyncStatus } from "@/src/apple-sync";
import {
  authorizeConnection,
  getConnectionGrants,
  type ConnectionGrantSummary,
  type ConnectionId,
} from "@/src/connections-client";
import { getCredentialConnections } from "@/src/credentials-client";
import { authorizeMailbox } from "@/src/mailboxes-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";
import type {
  VaultCredentialStatus,
  VaultProviderId,
} from "../../../lib/connections/credential-providers";
import type {
  ConnectablePluginEntry,
  PluginMarkId,
  ResolvedPlugin,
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
 * Connections screen: displays only connected accounts (OAuth/MCP, encrypted
 * credentials, and Apple Sync), with a header `+` button that opens a
 * searchable browser sheet to explore and add more.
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
  const credentials = credentialsQuery.data ?? [];
  const appleSync = appleSyncQuery.data ?? null;
  const loading = grantsQuery.isLoading;
  const refreshing =
    grantsQuery.isRefetching ||
    credentialsQuery.isRefetching ||
    appleSyncQuery.isRefetching;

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
        accessibilityLabel: "Add connection",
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

  const connectPlugin = async (plugin: ConnectablePluginEntry) => {
    if (connectingId) return;
    setConnectingId(plugin.connectionId);
    setActionError(null);
    setUserCode(null);
    try {
      const result =
        plugin.connectionId === "gmail"
          ? await authorizeMailbox()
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
      }
    } finally {
      if (mounted.current) setConnectingId(null);
    }
  };

  const inspectPlugin = (plugin: ResolvedPlugin) => {
    setBrowserOpen(false);
    router.push(`/settings/plugins/${plugin.id}`);
  };

  return (
    <>
      <SheetScaffold refreshing={refreshing} onRefresh={() => void refresh()}>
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
        ) : connectedEntries.length === 0 ? (
          <SettingsCard>
            <View className="items-center gap-3 px-6 py-8">
              <View className="size-12 items-center justify-center rounded-full bg-muted">
                <Icon
                  as={PlugIcon}
                  className="size-5 text-muted-foreground"
                />
              </View>
              <View className="items-center gap-1">
                <Text variant="label" weight="semibold" className="text-center">
                  No connections yet
                </Text>
                <Text
                  variant="secondary"
                  tone="muted"
                  className="text-center"
                >
                  Connect Gmail, Notion, Stripe, GitHub, Shopify, and more so
                  Pearl can work with your accounts.
                </Text>
              </View>
              <View className="pt-1">
                <Button
                  size="inline"
                  variant="primary"
                  icon={PlusIcon}
                  label="Browse connections"
                  onPress={openBrowser}
                />
              </View>
            </View>
          </SettingsCard>
        ) : (
          <>
            <Section title="Connected">
              {connectedEntries.map((entry, index) => (
                <ConnectedRow
                  key={entry.id}
                  entry={entry}
                  showSeparator={index < connectedEntries.length - 1}
                  onPress={() => router.push(entry.route as never)}
                />
              ))}
            </Section>
            <Text variant="caption" tone="muted" className="px-1">
              Tap a connection to manage permissions or disconnect. Tap + to add
              more.
            </Text>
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
        accessibilityLabel={`${entry.label}. ${entry.subtitle}`}
        onPress={onPress}
        className="flex-row items-center gap-3 px-4 py-3.5 active:bg-muted/50"
      >
        <PluginLogo id={entry.markId} size={38} />
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-2">
            <Text variant="label" weight="medium" numberOfLines={1}>
              {entry.label}
            </Text>
            <View
              className={`size-2 rounded-full ${
                entry.needsAttention ? "bg-amber-500" : "bg-emerald-500"
              }`}
            />
          </View>
          <Text variant="secondary" tone="muted" numberOfLines={1}>
            {entry.subtitle}
          </Text>
          {entry.attentionText ? (
            <Text variant="caption" className="text-amber-600">
              {entry.attentionText}
            </Text>
          ) : null}
        </View>
        <Icon as={ChevronRightIcon} className="size-4 text-muted-foreground" />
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
