import { useState } from "react";
import { Alert, Platform, Pressable, StyleSheet, View } from "react-native";
import * as Linking from "expo-linking";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLinkIcon, LockIcon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  deleteCredentialConnection,
  getCredentialConnections,
  saveCredentialConnection,
} from "@/src/credentials-client";
import { requireStepUpAuth } from "@/src/biometric-lock";
import { queryErrorMessage, queryKeys } from "@/src/query-client";
import {
  VAULT_PROVIDER_SPECS,
  type VaultCredentialStatus,
  type VaultProviderId,
} from "../../../../lib/connections/credential-providers";
import { capabilitiesForPlugin } from "../../../../lib/plugins/capabilities";

import { CapabilitiesCard, DetailRow } from "./plugin-status";

function confirmDisconnect(label: string): Promise<boolean> {
  const title = `Disconnect ${label}?`;
  const body = `Pearl will delete your stored ${label} credentials from encrypted storage until you connect again.`;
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

export function CredentialConnectionPanel({
  providerId,
  pluginLabel,
}: {
  readonly providerId: VaultProviderId;
  readonly pluginLabel: string;
}) {
  const queryClient = useQueryClient();
  const spec = VAULT_PROVIDER_SPECS[providerId];
  const capabilities = capabilitiesForPlugin(providerId);

  const query = useQuery({
    queryKey: queryKeys.credentialConnections,
    queryFn: getCredentialConnections,
    select: (items): VaultCredentialStatus | null =>
      items.find((entry) => entry.providerId === providerId) ?? null,
  });

  const status = query.data ?? null;
  const connected = status?.status === "connected";
  const unavailable = status?.status === "unavailable";

  const [values, setValues] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const showForm = !unavailable && (!connected || editing);
  const busy = saving || disconnecting;
  const error =
    actionError ??
    (query.error
      ? queryErrorMessage(query.error, "Could not load connection.")
      : null);

  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: queryKeys.credentialConnections,
    });
  };

  const handleSave = async () => {
    if (busy) return;
    setSaving(true);
    setActionError(null);
    try {
      const auth = await requireStepUpAuth(
        `Confirm saving ${pluginLabel} credentials`,
      );
      if (!auth.ok) {
        if (auth.error) setActionError(auth.error);
        return;
      }
      await saveCredentialConnection(providerId, values);
      setValues({});
      setEditing(false);
      await refresh();
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Could not save credentials.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDisconnect = async () => {
    if (busy) return;
    const confirmed = await confirmDisconnect(pluginLabel);
    if (!confirmed) return;
    const auth = await requireStepUpAuth(
      `Confirm disconnecting ${pluginLabel}`,
    );
    if (!auth.ok) {
      if (auth.error) setActionError(auth.error);
      return;
    }
    setDisconnecting(true);
    setActionError(null);
    try {
      await deleteCredentialConnection(providerId);
      setEditing(false);
      setValues({});
      await refresh();
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Could not disconnect.",
      );
    } finally {
      setDisconnecting(false);
    }
  };

  const statusDot = connected
    ? "bg-emerald-500"
    : unavailable
      ? "bg-amber-500"
      : "bg-muted-foreground/40";
  const statusLabel = connected
    ? "Connected"
    : unavailable
      ? "Unavailable"
      : "Not connected";

  return (
    <View className="gap-5">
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
        title="Connection"
        footer="Credentials are verified with the provider and encrypted at rest (AES-256-GCM). Pearl never displays saved secrets again."
      >
        {query.isLoading && !status ? (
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
                <View className={`size-2 rounded-full ${statusDot}`} />
                <Text variant="caption" weight="medium">
                  {statusLabel}
                </Text>
              </View>
            </View>

            {connected && status?.accountLabel ? (
              <>
                <View
                  className="ml-4 bg-border"
                  style={{ height: StyleSheet.hairlineWidth }}
                />
                <DetailRow label="Account" value={status.accountLabel} />
              </>
            ) : null}

            {spec.docsUrl ? (
              <>
                <View
                  className="ml-4 bg-border"
                  style={{ height: StyleSheet.hairlineWidth }}
                />
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={`Open ${pluginLabel} key settings`}
                  onPress={() => void Linking.openURL(spec.docsUrl!)}
                  className="flex-row items-center justify-between gap-3 px-4 py-3.5 active:bg-muted/50"
                >
                  <Text variant="secondary" tone="muted">
                    Where to get credentials
                  </Text>
                  <View className="flex-row items-center gap-1.5">
                    <Text variant="body" weight="medium">
                      Open {pluginLabel}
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

      {showForm ? (
        <SettingsCard>
          <View className="gap-3.5 px-4 py-4">
            <View className="flex-row items-start gap-2.5">
              <View className="mt-0.5 size-6 items-center justify-center rounded-full bg-muted">
                <Icon
                  as={LockIcon}
                  className="size-3.5 text-muted-foreground"
                />
              </View>
              <Text
                variant="secondary"
                tone="muted"
                className="min-w-0 flex-1 leading-5"
              >
                {spec.helpText}
              </Text>
            </View>

            {spec.fields.map((field) => (
              <TextField
                key={field.key}
                label={field.label}
                placeholder={field.placeholder}
                value={values[field.key] ?? ""}
                onChangeText={(text) =>
                  setValues((prev) => ({ ...prev, [field.key]: text }))
                }
                secureTextEntry={Boolean(field.secret && !field.multiline)}
                multiline={field.multiline}
                numberOfLines={field.multiline ? 4 : 1}
                autoCapitalize={field.autoCapitalize ?? "none"}
                autoCorrect={false}
                spellCheck={field.secret ? false : undefined}
                textContentType={field.secret ? "none" : undefined}
                keyboardType={field.keyboardType ?? "default"}
                editable={!busy}
              />
            ))}

            <View className="flex-row items-center gap-2.5 pt-1">
              <Button
                variant="primary"
                label={connected ? "Save new credentials" : `Connect ${pluginLabel}`}
                loading={saving}
                loadingLabel="Verifying…"
                disabled={busy}
                onPress={() => void handleSave()}
                className="flex-1"
              />
              {connected ? (
                <Button
                  size="inline"
                  variant="secondary"
                  label="Cancel"
                  disabled={busy}
                  onPress={() => {
                    setEditing(false);
                    setValues({});
                    setActionError(null);
                  }}
                />
              ) : null}
            </View>
          </View>
        </SettingsCard>
      ) : connected ? (
        <View className="flex-row items-center gap-2.5">
          <Button
            size="inline"
            variant="secondary"
            label="Update credentials"
            disabled={busy}
            onPress={() => {
              setActionError(null);
              setEditing(true);
            }}
            className="flex-1"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Disconnect ${pluginLabel}`}
            disabled={busy}
            onPress={() => void handleDisconnect()}
            className="min-h-11 items-center justify-center rounded-full bg-destructive/10 px-4 active:opacity-80 disabled:opacity-50"
          >
            <Text variant="body" weight="medium" tone="destructive">
              {disconnecting ? "Disconnecting…" : "Disconnect"}
            </Text>
          </Pressable>
        </View>
      ) : null}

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
