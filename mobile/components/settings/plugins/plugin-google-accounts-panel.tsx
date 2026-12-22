import { useEffect, useRef, useState } from "react";
import { Alert, Platform, StyleSheet, View } from "react-native";
import * as Linking from "expo-linking";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useOAuthReturnRefresh } from "@/components/settings/use-oauth-return-refresh";
import { Button } from "@/components/ui/button";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  authorizeGoogleAccount,
  listGoogleAccounts,
  revokeGoogleAccount,
  updateGoogleAccountNickname,
  type GoogleAccountStatus,
  type GoogleAccountSummary,
} from "@/src/google-accounts-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";
import {
  capabilitiesForConnection,
  type PluginCapabilities,
} from "../../../../lib/plugins/capabilities";
import type { ConnectionId } from "@/src/connections-client";

import { validatedHttpsUrl } from "./plugin-helpers";
import { CapabilitiesCard } from "./plugin-status";

const EMPTY_ACCOUNTS: readonly GoogleAccountSummary[] = [];

function statusLabel(status: GoogleAccountStatus): string {
  switch (status) {
    case "connected":
      return "Connected";
    case "legacy":
      return "Needs update";
    case "not-connected":
      return "Not connected";
    case "unavailable":
      return "Unavailable";
    default:
      return "Unable to verify";
  }
}

function accountName(account: GoogleAccountSummary): string {
  return (
    account.nickname?.trim() ||
    account.emailLabel?.trim() ||
    "Google account"
  );
}

function confirmDisconnect(account: GoogleAccountSummary): Promise<boolean> {
  const title = "Disconnect this Google account?";
  const body = `${accountName(account)} will be disconnected from Gmail, Calendar, Drive, Docs, Sheets, Slides, and Contacts.`;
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

export function GoogleAccountsPanel({
  connectionId,
  pluginLabel,
  showCapabilities = true,
}: {
  readonly connectionId: ConnectionId;
  readonly pluginLabel: string;
  readonly showCapabilities?: boolean;
}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.googleAccounts,
    queryFn: listGoogleAccounts,
  });
  const accounts = query.data ?? EMPTY_ACCOUNTS;
  const [busyId, setBusyId] = useState<string | "add" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [userCode, setUserCode] = useState<string | null>(null);
  const [nicknames, setNicknames] = useState<Record<string, string>>({});
  const mounted = useRef(true);
  const waitingForReturn = useRef(false);
  const capabilities = capabilitiesForConnection(connectionId);
  const busy = query.isFetching || busyId !== null;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const reload = async () => {
    setActionError(null);
    await Promise.all([
      query.refetch(),
      queryClient.invalidateQueries({ queryKey: queryKeys.connectionGrants }),
      queryClient.invalidateQueries({ queryKey: queryKeys.connections }),
      queryClient.invalidateQueries({ queryKey: queryKeys.mailboxes }),
    ]);
  };

  useOAuthReturnRefresh(waitingForReturn, reload);

  const authorize = async (accountId?: string) => {
    if (busy) return;
    setBusyId(accountId ?? "add");
    setActionError(null);
    setUserCode(null);
    try {
      const result = await authorizeGoogleAccount(accountId);
      const url = validatedHttpsUrl(result.url);
      if (!url) {
        throw new Error("The authorization link is not a valid HTTPS URL.");
      }
      if (mounted.current && result.userCode) setUserCode(result.userCode);
      waitingForReturn.current = true;
      await Linking.openURL(url);
    } catch (cause) {
      waitingForReturn.current = false;
      if (mounted.current) {
        setActionError(
          cause instanceof Error
            ? cause.message
            : "Could not open authorization. Try again.",
        );
      }
    } finally {
      if (mounted.current) setBusyId(null);
    }
  };

  const saveNickname = async (account: GoogleAccountSummary) => {
    if (busy) return;
    setBusyId(account.id);
    setActionError(null);
    try {
      const nickname = nicknames[account.id]?.trim() || null;
      const next = await updateGoogleAccountNickname(account.id, nickname);
      queryClient.setQueryData(queryKeys.googleAccounts, next);
    } catch (cause) {
      if (mounted.current) {
        setActionError(
          cause instanceof Error ? cause.message : "Could not save nickname.",
        );
      }
    } finally {
      if (mounted.current) setBusyId(null);
    }
  };

  const disconnect = async (account: GoogleAccountSummary) => {
    if (busy || !(await confirmDisconnect(account))) return;
    setBusyId(account.id);
    setActionError(null);
    try {
      const next = await revokeGoogleAccount(account.id);
      queryClient.setQueryData(queryKeys.googleAccounts, next);
      await reload();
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

  const connectedCount = accounts.filter(
    (account) => account.status === "connected",
  ).length;
  const error =
    actionError ??
    (query.error
      ? queryErrorMessage(query.error, "Could not load Google accounts.")
      : null);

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

      <Section
        title="Google accounts"
        footer={`Each account works across Gmail, Calendar, Drive, Docs, Sheets, Slides, and Contacts. ${pluginLabel} uses the same list.`}
      >
        {query.isPending ? (
          <View className="py-5">
            <LoadingCenter />
          </View>
        ) : accounts.length === 0 ? (
          <View className="px-4 py-3.5">
            <Text variant="secondary" tone="muted">
              No Google accounts connected yet.
            </Text>
          </View>
        ) : (
          accounts.map((account, index) => {
            const rowBusy = busyId === account.id;
            const nickname =
              nicknames[account.id] ?? account.nickname ?? "";
            const savedNickname = account.nickname?.trim() ?? "";
            return (
              <View key={account.id}>
                {index > 0 ? (
                  <View
                    className="ml-4 bg-border"
                    style={{ height: StyleSheet.hairlineWidth }}
                  />
                ) : null}
                <View className="gap-3 px-4 py-3.5">
                  <View className="flex-row items-start justify-between gap-3">
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text variant="label" weight="medium" numberOfLines={1}>
                        {accountName(account)}
                      </Text>
                      {account.nickname?.trim() && account.emailLabel ? (
                        <Text
                          variant="secondary"
                          tone="muted"
                          numberOfLines={1}
                        >
                          {account.emailLabel}
                        </Text>
                      ) : null}
                      <Text
                        variant="caption"
                        tone={
                          account.status === "legacy" ? "default" : "muted"
                        }
                      >
                        {statusLabel(account.status)}
                        {account.detail ? ` · ${account.detail}` : ""}
                      </Text>
                    </View>
                    <View
                      className={`mt-1.5 size-2 rounded-full ${
                        account.status === "connected"
                          ? "bg-emerald-500"
                          : account.status === "legacy"
                            ? "bg-amber-500"
                            : "bg-muted-foreground/40"
                      }`}
                    />
                  </View>

                  <TextField
                    size="compact"
                    value={nickname}
                    placeholder="Nickname (optional)"
                    accessibilityLabel={`Nickname for ${accountName(account)}`}
                    onChangeText={(value) =>
                      setNicknames((current) => ({
                        ...current,
                        [account.id]: value,
                      }))
                    }
                    onSubmitEditing={() => void saveNickname(account)}
                  />

                  <View className="flex-row flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      label={
                        account.status === "connected"
                          ? "Update permissions"
                          : "Connect"
                      }
                      loading={rowBusy}
                      loadingLabel="Working…"
                      disabled={busy}
                      onPress={() => void authorize(account.id)}
                    />
                    {nickname.trim() !== savedNickname ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        label="Save nickname"
                        loading={rowBusy}
                        loadingLabel="Saving…"
                        disabled={busy}
                        onPress={() => void saveNickname(account)}
                      />
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      label="Disconnect"
                      disabled={busy}
                      onPress={() => void disconnect(account)}
                    />
                  </View>
                </View>
              </View>
            );
          })
        )}
      </Section>

      <Button
        variant="primary"
        label="Add Google account"
        loading={busyId === "add"}
        loadingLabel="Opening…"
        disabled={busy}
        onPress={() => void authorize()}
      />

      {showCapabilities && capabilities ? (
        <CapabilitiesCard
          capabilities={capabilities as PluginCapabilities}
          heading={
            connectedCount > 0
              ? `What Pearl can do with ${pluginLabel}`
              : `What Pearl can do after you connect ${pluginLabel}`
          }
        />
      ) : null}
    </View>
  );
}
