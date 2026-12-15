import { useEffect, useRef, useState } from "react";
import { Alert, Platform, Pressable, StyleSheet, View } from "react-native";
import * as Linking from "expo-linking";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircleIcon,
  ExternalLinkIcon,
  RefreshCwIcon,
} from "@/components/ui/icons";

import { useOAuthReturnRefresh } from "@/components/settings/use-oauth-return-refresh";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import { canStartConnectionAuthorization } from "../../../../lib/connections/availability";
import { capabilitiesForConnection } from "../../../../lib/plugins/capabilities";
import {
  authorizeConnection,
  getConnectionGrants,
  revokeConnection,
  type ConnectionGrantSummary,
  type ConnectionId,
} from "@/src/connections-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

import { CapabilitiesCard, DetailRow } from "./plugin-status";
import { STATUS_LABEL, validatedHttpsUrl } from "./plugin-helpers";
import { GithubAccessSections } from "./plugin-github-panel";
import { ExpoProjectsSection } from "./plugin-expo-panel";
import {
  VercelProjectsSection,
  VercelResourcesSections,
} from "./plugin-vercel-panel";

const GITHUB_NON_HEADER_SCOPES = new Set(["openid", "offline_access"]);

/** Filter out GitHub OIDC meta-scopes that GitHub's X-OAuth-Scopes never echoes. */
export function effectiveMissingScopes(
  grant: ConnectionGrantSummary | null,
): readonly string[] {
  const raw = grant?.missingScopes ?? [];
  if (!grant || raw.length === 0) return [];
  if (grant.id !== "github") return raw;
  return raw.filter((scope) => !GITHUB_NON_HEADER_SCOPES.has(scope.toLowerCase()));
}

function readableAccountName(
  grant: ConnectionGrantSummary,
  pluginLabel: string,
): string {
  if (grant.github?.login) return `@${grant.github.login}`;
  if (grant.vercel?.username) {
    const teams = grant.vercel.teams.length;
    return teams > 0
      ? `${grant.vercel.username} · ${teams} ${teams === 1 ? "team" : "teams"}`
      : grant.vercel.username;
  }
  if (grant.accountLabel?.trim()) return grant.accountLabel.trim();
  return `Your ${pluginLabel} account`;
}

function attentionMessageForGrant(
  grant: ConnectionGrantSummary | null,
  missing: readonly string[],
): string | null {
  if (!grant || grant.status !== "connected") return null;
  if (grant.github) {
    if (!grant.github.hasRepoScope) {
      return "Repository access is missing. Update permissions so Pearl can push branches and open draft pull requests.";
    }
    const blocked = grant.github.repos.filter((repo) => !repo.canPush);
    if (blocked.length > 0) {
      const owners = [
        ...new Set(
          blocked.map((repo) => repo.fullName.split("/")[0]!).filter(Boolean),
        ),
      ];
      return `Pearl cannot push in ${owners.join(", ")}. Approve organization access on GitHub, then tap Update permissions.`;
    }
  }
  if (missing.length > 0) {
    return `Missing permissions: ${missing.join(", ")}. Tap Update permissions to re-authorize.`;
  }
  return null;
}

function confirmDisconnectPrompt(pluginLabel: string): Promise<boolean> {
  const title = `Disconnect ${pluginLabel}?`;
  const body = `Pearl will stop accessing your ${pluginLabel} account until you connect it again.`;
  if (Platform.OS === "web") {
    return Promise.resolve(
      typeof window !== "undefined" && window.confirm(`${title}\n\n${body}`),
    );
  }
  return new Promise((resolve) => {
    Alert.alert(title, body, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      {
        text: "Disconnect",
        style: "destructive",
        onPress: () => resolve(true),
      },
    ]);
  });
}

export function ConnectionPanel({
  connectionId,
  pluginLabel,
}: {
  readonly connectionId: ConnectionId;
  readonly pluginLabel: string;
}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.connectionGrants,
    queryFn: getConnectionGrants,
    select: (items): ConnectionGrantSummary | null =>
      items.find((entry) => entry.id === connectionId) ?? null,
  });
  const grant = query.data ?? null;
  const loading = query.isFetching;
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [rawUserCode, setUserCode] = useState<string | null>(null);
  const [actionError, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const waitingForReturn = useRef(false);
  const busy = loading || connecting || disconnecting;
  const capabilities = capabilitiesForConnection(connectionId);
  const connected = grant?.status === "connected";
  const state = grant?.status;
  const userCode = connected ? null : rawUserCode;
  const missing = effectiveMissingScopes(grant);
  const attentionMessage = attentionMessageForGrant(grant, missing);
  const error =
    actionError ??
    (query.error
      ? queryErrorMessage(query.error, "Could not load connection.")
      : null);

  const refetch = query.refetch;
  const load = async () => {
    setError(null);
    await Promise.all([
      refetch(),
      queryClient.invalidateQueries({ queryKey: queryKeys.connections }),
    ]);
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useOAuthReturnRefresh(waitingForReturn, load);

  const authorize = async () => {
    if (
      busy ||
      (!canStartConnectionAuthorization(state) && state !== "connected")
    ) {
      return;
    }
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
          cause instanceof Error
            ? cause.message
            : "Could not open authorization. Try again.",
        );
        void load();
      }
    } finally {
      if (mounted.current) setConnecting(false);
    }
  };

  const disconnect = async () => {
    if (busy) return;
    const confirmed = await confirmDisconnectPrompt(pluginLabel);
    if (!confirmed) return;
    setDisconnecting(true);
    setError(null);
    setUserCode(null);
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

  const statusToneDot = connected
    ? attentionMessage
      ? "bg-amber-500"
      : "bg-emerald-500"
    : "bg-muted-foreground/40";

  const statusText = connected
    ? attentionMessage
      ? "Needs update"
      : "Connected"
    : state
      ? STATUS_LABEL[state]
      : "Checking…";

  return (
    <View className="gap-5">
      {userCode ? (
        <SettingsCard>
          <View className="gap-1 px-4 py-3.5">
            <Text variant="label" weight="semibold" selectable>
              Code: {userCode}
            </Text>
            <Text variant="secondary" tone="muted">
              Enter this code on the authorization page if prompted.
            </Text>
          </View>
        </SettingsCard>
      ) : null}

      {error ? (
        <Text
          variant="secondary"
          tone="destructive"
          accessibilityRole="alert"
          className="px-1"
        >
          {error}
        </Text>
      ) : null}

      {attentionMessage ? (
        <SettingsCard>
          <View className="flex-row items-start gap-3 px-4 py-3.5">
            <View className="mt-0.5 size-7 items-center justify-center rounded-full bg-amber-500/15">
              <Icon as={AlertCircleIcon} className="size-4 text-amber-600" />
            </View>
            <View className="min-w-0 flex-1 gap-2">
              <Text variant="secondary" className="leading-5">
                {attentionMessage}
              </Text>
              <View className="self-start">
                <Button
                  size="sm"
                  variant="primary"
                  label="Update permissions"
                  loading={connecting}
                  loadingLabel="Opening…"
                  disabled={busy}
                  onPress={() => void authorize()}
                />
              </View>
            </View>
          </View>
        </SettingsCard>
      ) : null}

      <Section
        title="Connection"
        footer={
          grant?.vercel && connected
            ? "Ask Pearl in chat to add another Vercel team — updating replaces the grant with one team."
            : state === "unavailable"
              ? grant?.detail ??
                "This connection is not configured for this app yet."
              : "Connected securely via OAuth. Pull down to refresh status."
        }
      >
        {loading && !grant ? (
          <View className="py-5">
            <LoadingCenter />
          </View>
        ) : (
          <View>
            <View className="flex-row items-center justify-between gap-3 px-4 py-3.5">
              <Text variant="secondary" tone="muted">
                Status
              </Text>
              <View className="flex-row items-center gap-1.5 rounded-full bg-muted px-2.5 py-1">
                <View className={`size-2 rounded-full ${statusToneDot}`} />
                <Text variant="caption" weight="medium">
                  {statusText}
                </Text>
              </View>
            </View>

            {grant && connected ? (
              <>
                <View
                  className="ml-4 bg-border"
                  style={{ height: StyleSheet.hairlineWidth }}
                />
                <DetailRow
                  label="Account"
                  value={readableAccountName(grant, pluginLabel)}
                />
              </>
            ) : null}

            {grant?.github?.manageUrl && connected ? (
              <>
                <View
                  className="ml-4 bg-border"
                  style={{ height: StyleSheet.hairlineWidth }}
                />
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel="Manage organization access on GitHub"
                  onPress={() => void Linking.openURL(grant.github!.manageUrl)}
                  className="flex-row items-center justify-between gap-3 px-4 py-3.5 active:bg-muted/50"
                >
                  <Text variant="secondary" tone="muted">
                    Organization access
                  </Text>
                  <View className="flex-row items-center gap-1.5">
                    <Text variant="body" weight="medium">
                      GitHub OAuth Apps
                    </Text>
                    <Icon
                      as={ExternalLinkIcon}
                      className="size-3.5 text-muted-foreground"
                    />
                  </View>
                </Pressable>
              </>
            ) : null}
          </View>
        )}
      </Section>

      {state === "unavailable" ? (
        <Text variant="secondary" tone="muted" className="px-1 leading-5">
          {grant?.detail ??
            "This connection is not configured for this app yet."}
        </Text>
      ) : connected ? (
          <View className="flex-row items-center gap-2.5">
            <Button
              size="inline"
              variant="secondary"
              icon={RefreshCwIcon}
              label="Update permissions"
              loading={connecting}
              loadingLabel="Opening…"
              disabled={busy}
              onPress={() => void authorize()}
              className="flex-1"
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Disconnect ${pluginLabel}`}
              disabled={busy}
              onPress={() => void disconnect()}
              className="min-h-11 items-center justify-center rounded-full bg-destructive/10 px-4 active:opacity-80 disabled:opacity-50"
            >
              <Text variant="body" weight="medium" tone="destructive">
                {disconnecting ? "Disconnecting…" : "Disconnect"}
              </Text>
            </Pressable>
          </View>
        ) : state === "unknown" ? (
          <View className="flex-row items-center gap-2.5">
            <Button
              size="inline"
              variant="primary"
              label={`Connect ${pluginLabel}`}
              loading={connecting}
              loadingLabel="Opening…"
              disabled={busy}
              onPress={() => void authorize()}
              className="flex-1"
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Disconnect ${pluginLabel}`}
              disabled={busy}
              onPress={() => void disconnect()}
              className="min-h-11 items-center justify-center rounded-full bg-destructive/10 px-4 active:opacity-80 disabled:opacity-50"
            >
              <Text variant="body" weight="medium" tone="destructive">
                {disconnecting ? "Disconnecting…" : "Disconnect"}
              </Text>
            </Pressable>
          </View>
        ) : (
          <Button
            variant="primary"
            label={`Connect ${pluginLabel}`}
            loading={connecting}
            loadingLabel="Opening…"
            disabled={busy}
            onPress={() => void authorize()}
          />
        )}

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

      {grant?.github && connected ? (
        <GithubAccessSections github={grant.github} />
      ) : null}
      {grant?.vercel && connected ? (
        <>
          <VercelProjectsSection username={grant.vercel.username} />
          <VercelResourcesSections username={grant.vercel.username} />
        </>
      ) : null}
      {connectionId === "expo" && connected ? <ExpoProjectsSection /> : null}
    </View>
  );
}
