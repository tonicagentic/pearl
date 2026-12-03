import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AppState,
  Platform,
  Pressable,
  TextInput,
  View,
} from "react-native";
import * as Linking from "expo-linking";
import { router, useFocusEffect } from "expo-router";

import { CoderToolsList } from "@/components/settings/code-section";
import { SettingsButton } from "@/components/settings/native";
import { PluginLogo } from "@/components/settings/plugin-logo";
import { SettingsCard } from "@/components/ui/settings-card";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import {
  capabilitiesForConnection,
  capabilitiesForPlugin,
  type PluginCapabilities,
} from "../../../../lib/plugins/capabilities";
import {
  fetchExpoProjectsCatalog,
  fetchGithubReposCatalog,
  fetchVercelProjectsCatalog,
  fetchVercelResourcesCatalog,
  type CatalogExpoAccount,
  type CatalogExpoProject,
  type CatalogRepo,
  type CatalogVercelDomain,
  type CatalogVercelIntegration,
  type CatalogVercelProject,
  type CatalogVercelStore,
  type CatalogVercelTeam,
  type ExpoProjectsCatalog,
  type GithubReposCatalog,
  type VercelProjectsCatalog,
  type VercelResourcesCatalog,
} from "@/src/catalog-client";
import {
  authorizeConnection,
  getConnectionGrants,
  getConnections,
  revokeConnection,
  type ConnectionGrantSummary,
  type ConnectionId,
  type ConnectionStatus,
} from "@/src/connections-client";
import {
  listMailboxes,
  type MailboxClientSummary,
} from "@/src/mailboxes-client";
import {
  fetchSandboxSettings,
  type SandboxSettings,
} from "@/src/sandbox-settings-client";

import { CapabilitiesCard, DetailRow, StatusCard } from "./plugin-status";
import {
  FILTER_THRESHOLD,
  STATUS_LABEL,
  validatedHttpsUrl,
} from "./plugin-helpers";
import { GithubAccessSections } from "./plugin-github-panel";
import { ExpoProjectsSection } from "./plugin-expo-panel";
import { VercelProjectsSection, VercelResourcesSections } from "./plugin-vercel-panel";

export function ConnectionPanel({
  connectionId,
  pluginLabel,
}: {
  readonly connectionId: ConnectionId;
  readonly pluginLabel: string;
}) {
  const [grant, setGrant] = useState<ConnectionGrantSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [userCode, setUserCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const waitingForReturn = useRef(false);
  const busy = loading || connecting || disconnecting;
  const capabilities = capabilitiesForConnection(connectionId);
  const connected = grant?.status === "connected";
  const state = grant?.status;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await getConnectionGrants();
      const item = items.find((entry) => entry.id === connectionId) ?? null;
      if (mounted.current) {
        setGrant(item);
        if (item?.status === "connected") setUserCode(null);
      }
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error ? cause.message : "Could not load grant.",
        );
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [connectionId]);

  useEffect(() => {
    mounted.current = true;
    void load();
    let previous = AppState.currentState;
    const subscription =
      Platform.OS === "web"
        ? null
        : AppState.addEventListener("change", (state) => {
            if (
              state === "active" &&
              previous !== "active" &&
              waitingForReturn.current
            ) {
              waitingForReturn.current = false;
              void load();
            }
            previous = state;
          });
    return () => {
      mounted.current = false;
      subscription?.remove();
    };
  }, [load]);

  const authorize = async () => {
    if (busy) return;
    setConnecting(true);
    setError(null);
    setUserCode(null);
    try {
      const result = await authorizeConnection(connectionId);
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
        setError(
          cause instanceof Error &&
            cause.message === "The authorization link is not a valid HTTPS URL."
            ? cause.message
            : "Could not open authorization. Try again.",
        );
      }
    } finally {
      if (mounted.current) setConnecting(false);
    }
  };

  const disconnect = async () => {
    if (busy) return;
    setDisconnecting(true);
    setError(null);
    try {
      await revokeConnection(connectionId);
      await load();
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error ? cause.message : "Could not disconnect.",
        );
      }
    } finally {
      if (mounted.current) setDisconnecting(false);
    }
  };

  return (
    <View className="gap-4">
      <View className="gap-3 rounded-[18px] bg-card px-4 py-4">
        <Text variant="label">Grant</Text>
        {loading && !grant ? (
          <LoadingCenter />
        ) : null}
        {grant ? (
          <View className="gap-2">
            <DetailRow label="Status" value={STATUS_LABEL[grant.status]} />
            <DetailRow
              label="Account"
              value={
                connected
                  ? (grant.accountLabel ??
                    grant.github?.login ??
                    grant.vercel?.username ??
                    `Your ${pluginLabel} account`)
                  : state === "unavailable"
                    ? "Not available on this deployment"
                    : "None connected"
              }
            />
            {grant.detail ? (
              <Text variant="secondary">
                {grant.detail}
              </Text>
            ) : null}
            {grant.missingScopes && grant.missingScopes.length > 0 ? (
              <Text variant="secondary" className="text-amber-600">
                Missing: {grant.missingScopes.join(", ")}
              </Text>
            ) : null}
            {grant.github ? (
              <Text variant="secondary">
                GitHub @{grant.github.login}
                {grant.github.hasRepoScope ? " · repo ok" : " · needs repo"}
                {grant.github.repos.some((repo) => !repo.canPush)
                  ? " · some pinned repos blocked"
                  : ""}
              </Text>
            ) : null}
            {grant.vercel ? (
              <>
                <Text variant="secondary">
                  Vercel {grant.vercel.username}
                  {grant.vercel.teams.length > 0
                    ? ` · ${grant.vercel.teams.length} team${grant.vercel.teams.length === 1 ? "" : "s"}`
                    : " · personal"}
                </Text>
                <Text variant="secondary">
                  Ask Pearl in chat to add another team — Update replaces the
                  grant with one team.
                </Text>
              </>
            ) : null}
            {grant.github?.manageUrl ? (
              <Pressable
                accessibilityRole="link"
                onPress={() => void Linking.openURL(grant.github!.manageUrl)}
              >
                <Text variant="secondary" tone="default" className="underline">
                  Authorized OAuth Apps
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {userCode ? (
          <View className="gap-1">
            <Text variant="label" weight="semibold" selectable>
              Code: {userCode}
            </Text>
            <Text variant="secondary">
              Enter this code on the authorization page if prompted.
            </Text>
          </View>
        ) : null}

        {error ? (
          <Text variant="secondary" tone="destructive" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}

        <View className="gap-2 pt-1">
          {connected ? (
            <SettingsButton
              hosted
              disabled={busy}
              label={connecting ? "Opening…" : "Update"}
              onPress={() => void authorize()}
            />
          ) : null}
          {state !== "connected" && state !== "unavailable" ? (
            <SettingsButton
              hosted
              disabled={busy}
              label={connecting ? "Opening…" : "Connect"}
              onPress={() => void authorize()}
            />
          ) : null}
          {state === "connected" || state === "unknown" ? (
            <SettingsButton
              hosted
              destructive
              disabled={busy}
              label={disconnecting ? "Disconnecting…" : "Disconnect"}
              onPress={() => void disconnect()}
            />
          ) : null}
          <SettingsButton
            hosted
            disabled={busy || state === "unavailable"}
            label={loading ? "Checking…" : "Refresh"}
            onPress={() => void load()}
            variant="plain"
          />
        </View>

        <Text variant="caption">
          Authorization is stored by Vercel Connect for your signed-in account.
          Update reopens consent without disconnecting first. Pearl never stores
          provider tokens in this app.
        </Text>
      </View>

      {grant?.github ? <GithubAccessSections github={grant.github} /> : null}
      {grant?.vercel && connected ? (
        <>
          <VercelProjectsSection username={grant.vercel.username} />
          <VercelResourcesSections username={grant.vercel.username} />
        </>
      ) : null}
      {connectionId === "expo" && connected ? <ExpoProjectsSection /> : null}

      {capabilities ? (
        <CapabilitiesCard
          capabilities={capabilities}
          heading={
            connected
              ? "What Pearl can do"
              : "What Pearl can do after you connect"
          }
        />
      ) : null}
    </View>
  );
}


