import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Platform, Pressable, View } from "react-native";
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
import { Text } from "@/components/ui/text";
import {
  disconnectAppleSource,
  fetchAppleSyncStatus,
  getApplePermissionStatus,
  isAppleCalendarNativeAvailable,
  listDeviceAppleReminderLists,
  openDeviceSettings,
  requestApplePermission,
  syncAppleReminders,
  type ApplePermissionState,
  type AppleSyncKindStatus,
  type DeviceAppleSource,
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

export function AppleRemindersScreen() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AppleSyncKindStatus | null>(null);
  const [permission, setPermission] =
    useState<ApplePermissionState>("undetermined");
  const [lists, setLists] = useState<readonly DeviceAppleSource[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const nativeAvailable = isAppleCalendarNativeAvailable();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [syncStatus, perm] = await Promise.all([
        fetchAppleSyncStatus(),
        getApplePermissionStatus("reminders"),
      ]);
      const reminderStatus = syncStatus.sources.reminders;
      let deviceLists: readonly DeviceAppleSource[] = [];
      if (perm === "granted") {
        deviceLists = await listDeviceAppleReminderLists();
      }
      if (!mounted.current) return;
      setStatus(reminderStatus);
      setPermission(perm);
      setLists(deviceLists);
      if (reminderStatus.selectedSourceIds.length > 0) {
        setSelectedIds([...reminderStatus.selectedSourceIds]);
      } else {
        setSelectedIds(deviceLists.map((item) => item.id));
      }
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load Apple Reminders status.",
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

  const toggleList = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const enableOrSync = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      let perm = permission;
      if (perm !== "granted") {
        perm = await requestApplePermission("reminders");
        if (mounted.current) setPermission(perm);
      }
      if (perm !== "granted") {
        if (perm === "denied") {
          setError(
            "Reminders access is turned off in iOS Settings. Open Settings to allow Pearl.",
          );
        }
        return;
      }
      const deviceLists = await listDeviceAppleReminderLists();
      const targetIds =
        selectedIds.length > 0
          ? selectedIds
          : deviceLists.map((item) => item.id);
      await syncAppleReminders(targetIds);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.appleSyncStatus,
      });
      await load();
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not sync Apple Reminders.",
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
      void disconnectAppleSource("reminders")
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
      "Disconnect Apple Reminders?",
      "Pearl will stop syncing reminders from this iPhone and remove the synced copy from your account.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Disconnect", style: "destructive", onPress: run },
      ],
    );
  };

  const statusText = !nativeAvailable
    ? "Requires updated iOS build"
    : status?.enabled
      ? `Synced · ${status.itemCount} reminder${status.itemCount === 1 ? "" : "s"}`
      : permission === "denied"
        ? "Permission denied"
        : "Not connected";

  return (
    <>
      <Stack.Screen
        options={{
          title: "Apple Reminders",
          headerBackButtonDisplayMode: "minimal",
        }}
      />
      <SettingsForm
        footer={
          <SettingsFormText tone="secondary">
            Synced privately to your Pearl account when this iPhone is active.
            Creating or completing a reminder from chat always asks for your
            approval first.
          </SettingsFormText>
        }
      >
        <SettingsFormText>
          Sync your iPhone Reminders so Pearl can check upcoming to-dos, list
          your reminder lists, and add or complete reminders with your approval.
        </SettingsFormText>

        {Platform.OS !== "ios" ? (
          <SettingsFormText tone="secondary">
            Apple Reminders sync is only available on iPhone and iPad.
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
                    : "Enable Apple Reminders"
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

        {permission === "granted" && lists.length > 0 ? (
          <SettingsSection title="Reminder lists to sync">
            {lists.map((list) => {
              const checked = selectedIds.includes(list.id);
              return (
                <Pressable
                  key={list.id}
                  onPress={() => toggleList(list.id)}
                  className="flex-row items-center justify-between px-4 py-3"
                >
                  <View className="flex-row items-center gap-2.5">
                    {list.color ? (
                      <View
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: list.color }}
                      />
                    ) : null}
                    <Text variant="body">{list.title}</Text>
                  </View>
                  <Text
                    variant="caption"
                    className={checked ? "text-foreground" : "text-muted-foreground"}
                  >
                    {checked ? "Included" : "Off"}
                  </Text>
                </Pressable>
              );
            })}
          </SettingsSection>
        ) : null}

        <SettingsSection title="What Pearl can do">
          <SettingsFormText tone="secondary">
            • Read open and completed reminders across your chosen lists
          </SettingsFormText>
          <SettingsFormText>Needs your approval</SettingsFormText>
          <SettingsFormText tone="secondary">
            • Create new reminders on your iPhone
          </SettingsFormText>
          <SettingsFormText tone="secondary">
            • Mark existing reminders complete
          </SettingsFormText>
        </SettingsSection>
      </SettingsForm>
    </>
  );
}
