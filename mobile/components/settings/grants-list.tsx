import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Linking, Pressable, View } from "react-native";

import { PluginLogo } from "@/components/settings/plugin-logo";
import {
  STATUS_LABEL,
  validatedHttpsUrl,
} from "@/components/settings/plugins/plugin-helpers";
import { useOAuthReturnRefresh } from "@/components/settings/use-oauth-return-refresh";
import { Button } from "@/components/ui/button";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Text } from "@/components/ui/text";
import {
  authorizeConnection,
  getConnectionGrants,
  revokeConnection,
  type ConnectionGrantSummary,
  type ConnectionId,
} from "@/src/connections-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";
import type { PluginMarkId } from "../../../lib/plugins/catalog";

/** Per-user grant cards with Connect / Update / Disconnect. */
export function GrantsList() {
  const query = useQuery({
    queryKey: queryKeys.connectionGrants,
    queryFn: getConnectionGrants,
    select: (items) => items.filter((item) => item.status !== "unavailable"),
  });
  const grants = query.data ?? null;
  const loading = query.isFetching;
  const [busyId, setBusyId] = useState<ConnectionId | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [userCode, setUserCode] = useState<string | null>(null);
  const mounted = useRef(true);
  const waitingForReturn = useRef(false);
  const error =
    actionError ??
    (query.error ? queryErrorMessage(query.error, "Could not load grants.") : null);

  const refetch = query.refetch;
  const load = useCallback(async () => {
    setActionError(null);
    await refetch();
  }, [refetch]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useOAuthReturnRefresh(waitingForReturn, load);

  const authorize = async (id: ConnectionId) => {
    if (busyId) return;
    setBusyId(id);
    setActionError(null);
    setUserCode(null);
    try {
      const result = await authorizeConnection(id);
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
          cause instanceof Error ? cause.message : "Could not open authorization.",
        );
      }
    } finally {
      if (mounted.current) setBusyId(null);
    }
  };

  const disconnect = async (id: ConnectionId) => {
    if (busyId) return;
    setBusyId(id);
    setActionError(null);
    try {
      await revokeConnection(id);
      await load();
    } catch (cause) {
      if (mounted.current) {
        setActionError(
          cause instanceof Error ? cause.message : "Could not disconnect.",
        );
      }
    } finally {
      if (mounted.current) setBusyId(null);
    }
  };

  return (
    <View className="gap-3">
      <View className="gap-1 px-1">
        <Text variant="body" tone="muted" weight="medium">
          Your grants
        </Text>
        <Text variant="secondary">
          Pearl acts as you with these accounts. Update refreshes scopes without
          disconnecting first.
        </Text>
      </View>

      <Button
        label={loading ? "Loading…" : "Refresh grants"}
        loading={loading}
        loadingLabel="Loading…"
        disabled={busyId !== null}
        size="inline"
        variant="quiet"
        onPress={() => void load()}
      />

      {loading && !grants ? (
        <LoadingCenter />
      ) : null}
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
        <Text
          selectable
          variant="body"
          weight="semibold"
          className="px-1"
        >
          Code: {userCode}
        </Text>
      ) : null}

      {grants?.map((grant) => {
        const busy = busyId === grant.id;
        const connected = grant.status === "connected";
        const canConnect =
          grant.status !== "connected" && grant.status !== "unavailable";
        return (
          <View
            key={grant.id}
            className="gap-3 rounded-[18px] bg-card px-4 py-4"
          >
            <View className="flex-row items-start gap-3">
              <PluginLogo id={grant.id as PluginMarkId} size={40} />
              <View className="min-w-0 flex-1 gap-1">
                <Text variant="label">{grant.label}</Text>
                <GrantBody grant={grant} />
              </View>
            </View>
            <View className="flex-row flex-wrap gap-2">
              {connected ? (
                <ActionChip
                  disabled={busy}
                  label={busy ? "Opening…" : "Update"}
                  onPress={() => void authorize(grant.id)}
                />
              ) : null}
              {canConnect ? (
                <ActionChip
                  disabled={busy}
                  label={busy ? "Opening…" : "Connect"}
                  onPress={() => void authorize(grant.id)}
                />
              ) : null}
              {connected || grant.status === "unknown" ? (
                <ActionChip
                  destructive
                  disabled={busy}
                  label={busy ? "Working…" : "Disconnect"}
                  onPress={() => void disconnect(grant.id)}
                />
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function GrantBody({ grant }: { readonly grant: ConnectionGrantSummary }) {
  const connected = grant.status === "connected";
  return (
    <View className="gap-1">
      <Text variant="secondary">
        {STATUS_LABEL[grant.status]}
        {connected && grant.accountLabel ? ` · ${grant.accountLabel}` : ""}
      </Text>
      {grant.detail ? (
        <Text variant="secondary">{grant.detail}</Text>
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
            : grant.github.repos.length > 0
              ? " · can push pinned repos"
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
            Ask Pearl in chat to add another team — Update replaces the grant
            with one team.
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
  );
}

function ActionChip({
  label,
  onPress,
  disabled,
  destructive,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly destructive?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      className="min-h-10 justify-center rounded-xl border border-border/60 px-3 active:bg-muted/60 disabled:opacity-50"
      onPress={onPress}
    >
      <Text
        variant="secondary"
        weight="medium"
        tone={destructive ? "destructive" : "default"}
      >
        {label}
      </Text>
    </Pressable>
  );
}
