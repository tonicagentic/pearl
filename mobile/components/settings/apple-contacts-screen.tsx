import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Platform } from "react-native";
import { Stack, useFocusEffect } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";

import {
  SettingsButton,
  SettingsForm,
  SettingsFormText,
  SettingsLabeledValue,
  SettingsSection,
} from "@/components/ui/settings-form";
import { LoadingCenter } from "@/components/ui/loading-center";
import {
  disconnectAppleSource,
  fetchAppleSyncStatus,
  getApplePermissionStatus,
  isAppleContactsNativeAvailable,
  openDeviceSettings,
  requestApplePermission,
  syncAppleContacts,
  type ApplePermissionState,
  type AppleSyncKindStatus,
} from "@/src/apple-sync";
import { queryKeys } from "@/src/query-client";

function formatLastSynced(iso: string | null): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Recently";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function AppleContactsScreen() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AppleSyncKindStatus | null>(null);
  const [permission, setPermission] =
    useState<ApplePermissionState>("undetermined");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const nativeAvailable = isAppleContactsNativeAvailable();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [syncStatus, perm] = await Promise.all([
        fetchAppleSyncStatus(),
        getApplePermissionStatus("contacts"),
      ]);
      if (!mounted.current) return;
      setStatus(syncStatus.sources.contacts);
      setPermission(perm);
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load Apple Contacts status.",
        );
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const enableOrSync = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      let perm = permission;
      if (perm !== "granted") {
        perm = await requestApplePermission("contacts");
        if (mounted.current) setPermission(perm);
      }
      if (perm !== "granted") {
        if (perm === "denied") {
          setError(
            "Contacts access is turned off in iOS Settings. Open Settings to allow Pearl.",
          );
        }
        return;
      }
      await syncAppleContacts();
      await queryClient.invalidateQueries({
        queryKey: queryKeys.appleSyncStatus,
      });
      await load();
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not sync Apple Contacts.",
        );
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const confirmDisconnect = () => {
    const run = () => {
      if (busy) return;
      setBusy(true);
      setError(null);
      void disconnectAppleSource("contacts")
        .then(() =>
          queryClient.invalidateQueries({
            queryKey: queryKeys.appleSyncStatus,
          }),
        )
        .then(() => load())
        .catch((cause) => {
          if (mounted.current) {
            setError(
              cause instanceof Error ? cause.message : "Could not disconnect.",
            );
          }
        })
        .finally(() => {
          if (mounted.current) setBusy(false);
        });
    };

    Alert.alert(
      "Disconnect Apple Contacts?",
      "Pearl will stop syncing contacts from this iPhone and delete the synced directory from your account.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Disconnect", style: "destructive", onPress: run },
      ],
    );
  };

  const statusText = !nativeAvailable
    ? "Requires updated iOS build"
    : status?.enabled
      ? `Synced · ${status.itemCount} contact${status.itemCount === 1 ? "" : "s"}`
      : permission === "denied"
        ? "Permission denied"
        : "Not connected";

  return (
    <>
      <Stack.Screen
        options={{
          title: "Apple Contacts",
          headerBackButtonDisplayMode: "minimal",
        }}
      />
      <SettingsForm
        footer={
          <SettingsFormText tone="secondary">
            Only names, companies, email addresses, phone numbers, and
            birthdays are synced privately to your account. Pearl never edits
            your iPhone contacts.
          </SettingsFormText>
        }
      >
        <SettingsFormText>
          Sync your iPhone Contacts so Pearl can look up email addresses, phone
          numbers, and companies when drafting messages or scheduling meetings.
        </SettingsFormText>

        {Platform.OS !== "ios" ? (
          <SettingsFormText tone="secondary">
            Apple Contacts sync is only available on iPhone and iPad.
          </SettingsFormText>
        ) : null}

        {error ? (
          <SettingsFormText tone="destructive">{error}</SettingsFormText>
        ) : null}

        {loading && !status ? <LoadingCenter /> : null}

        <SettingsSection title="This iPhone">
          <SettingsLabeledValue label="Status" value={statusText} />
          {status?.lastSyncedAt ? (
            <SettingsLabeledValue
              label="Last synced"
              value={formatLastSynced(status.lastSyncedAt)}
            />
          ) : null}
          {permission === "denied" ? (
            <SettingsButton
              label="Open iOS Settings"
              onPress={openDeviceSettings}
            />
          ) : nativeAvailable ? (
            <SettingsButton
              disabled={busy}
              label={
                busy
                  ? "Syncing…"
                  : status?.enabled
                    ? "Sync now"
                    : "Enable Apple Contacts"
              }
              onPress={() => void enableOrSync()}
            />
          ) : null}
          {status?.enabled ? (
            <SettingsButton
              destructive
              disabled={busy}
              label="Disconnect"
              onPress={confirmDisconnect}
            />
          ) : null}
        </SettingsSection>

        <SettingsSection title="What Pearl can do">
          <SettingsFormText tone="secondary">
            • Look up a person’s email address, phone number, company, or
            birthday
          </SettingsFormText>
          <SettingsFormText tone="secondary">
            • Read-only — Pearl never modifies or deletes your contacts
          </SettingsFormText>
        </SettingsSection>
      </SettingsForm>
    </>
  );
}
