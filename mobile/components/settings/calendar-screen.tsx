import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Platform,
  Pressable,
  View,
} from "react-native";
import * as Linking from "expo-linking";
import { Stack, useFocusEffect } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";

import {
  STATUS_LABEL,
  validatedHttpsUrl,
} from "@/components/settings/plugins/plugin-helpers";
import { useOAuthReturnRefresh } from "@/components/settings/use-oauth-return-refresh";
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
  capabilitiesForConnection,
  type PluginCapabilities,
} from "../../../lib/plugins/capabilities";
import {
  disconnectAppleSource,
  fetchAppleSyncStatus,
  getApplePermissionStatus,
  isAppleCalendarNativeAvailable,
  listDeviceAppleCalendars,
  openDeviceSettings,
  requestApplePermission,
  syncAppleCalendar,
  type ApplePermissionState,
  type AppleSyncKindStatus,
  type DeviceAppleSource,
} from "@/src/apple-sync";
import {
  authorizeConnection,
  getConnectionGrants,
  revokeConnection,
  type ConnectionGrantSummary,
} from "@/src/connections-client";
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

function formatSyncDevice(
  status: AppleSyncKindStatus | null,
): string {
  const name = status?.lastSyncedDevice.deviceName?.trim() || null;
  const id = status?.lastSyncedDevice.deviceId?.trim() || null;
  if (!name && !id) return "Unknown";
  if (!id) return name!;
  return `${name ?? "iOS device"} · ${id.slice(-6)}`;
}

/** Mobile Settings → Calendar: Google Calendar + on-device Apple Calendar (iOS). */
export function CalendarScreen() {
  const queryClient = useQueryClient();
  const [googleGrant, setGoogleGrant] =
    useState<ConnectionGrantSummary | null>(null);
  const [appleStatus, setAppleStatus] = useState<AppleSyncKindStatus | null>(
    null,
  );
  const [applePermission, setApplePermission] =
    useState<ApplePermissionState>("undetermined");
  const [deviceCalendars, setDeviceCalendars] = useState<
    readonly DeviceAppleSource[]
  >([]);
  const [selectedAppleCalendarIds, setSelectedAppleCalendarIds] = useState<
    string[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [userCode, setUserCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const waitingForReturn = useRef(false);
  const busy = loading || busyId !== null;
  const googleCapabilities = capabilitiesForConnection("calendar");
  const isIos = Platform.OS === "ios";
  const appleNativeAvailable = isAppleCalendarNativeAvailable();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [grants, syncStatus, perm] = await Promise.all([
        getConnectionGrants(),
        isIos ? fetchAppleSyncStatus().catch(() => null) : Promise.resolve(null),
        isIos
          ? getApplePermissionStatus("calendar")
          : Promise.resolve<ApplePermissionState>("unavailable"),
      ]);
      const calendars =
        isIos && perm === "granted" ? await listDeviceAppleCalendars() : [];
      if (mounted.current) {
        setGoogleGrant(
          grants.find((item) => item.id === "calendar") ?? null,
        );
        if (
          grants.some(
            (item) => item.id === "calendar" && item.status === "connected",
          )
        ) {
          setUserCode(null);
        }
        if (syncStatus) {
          const calState = syncStatus.sources.calendar;
          setAppleStatus(calState);
          if (calState.selectedSourceIds.length > 0) {
            setSelectedAppleCalendarIds([...calState.selectedSourceIds]);
          } else {
            setSelectedAppleCalendarIds(calendars.map((c) => c.id));
          }
        }
        setApplePermission(perm);
        setDeviceCalendars(calendars);
      }
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load calendar accounts.",
        );
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [isIos]);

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

  useOAuthReturnRefresh(waitingForReturn, load);

  const authorizeGoogle = async () => {
    if (busy) return;
    setBusyId("google");
    setError(null);
    setUserCode(null);
    try {
      const result = await authorizeConnection("calendar");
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
      }
    } finally {
      if (mounted.current) setBusyId(null);
    }
  };

  const disconnectGoogle = async () => {
    if (busy) return;
    setBusyId("google-disconnect");
    setError(null);
    try {
      await revokeConnection("calendar");
      await load();
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error ? cause.message : "Could not disconnect.",
        );
      }
    } finally {
      if (mounted.current) setBusyId(null);
    }
  };

  const confirmDisconnectGoogle = () => {
    const title = "Disconnect Google Calendar?";
    const body = googleGrant?.accountLabel?.trim() || "Google Calendar";
    const run = () => void disconnectGoogle();
    if (Platform.OS === "web") {
      if (
        typeof window !== "undefined" &&
        window.confirm(`${title}\n\n${body}`)
      ) {
        run();
      }
      return;
    }
    Alert.alert(title, body, [
      { text: "Cancel", style: "cancel" },
      { text: "Disconnect", style: "destructive", onPress: run },
    ]);
  };

  const toggleAppleCalendar = (id: string) => {
    setSelectedAppleCalendarIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const enableOrSyncAppleCalendar = async () => {
    if (busy) return;
    setBusyId("apple-sync");
    setError(null);
    try {
      let perm = applePermission;
      if (perm !== "granted") {
        perm = await requestApplePermission("calendar");
        if (mounted.current) setApplePermission(perm);
      }
      if (perm !== "granted") {
        if (perm === "denied") {
          setError(
            "Calendar access is turned off in iOS Settings. Open Settings to allow Pearl.",
          );
        }
        return;
      }
      const calendars = await listDeviceAppleCalendars();
      const targetIds =
        selectedAppleCalendarIds.length > 0
          ? selectedAppleCalendarIds
          : calendars.map((c) => c.id);
      await syncAppleCalendar(targetIds);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.appleSyncStatus,
      });
      await load();
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not sync Apple Calendar.",
        );
      }
    } finally {
      if (mounted.current) setBusyId(null);
    }
  };

  const confirmDisconnectApple = () => {
    const run = () => {
      if (busy) return;
      setBusyId("apple-disconnect");
      setError(null);
      void disconnectAppleSource("calendar")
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
          if (mounted.current) setBusyId(null);
        });
    };

    Alert.alert(
      "Disconnect Apple Calendar?",
      "Pearl will stop syncing events from this iPhone and remove the synced copy from your account.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Disconnect", style: "destructive", onPress: run },
      ],
    );
  };

  const googleConnected = googleGrant?.status === "connected";
  const appleStatusText = !appleNativeAvailable
    ? "Requires updated iOS build"
    : appleStatus?.enabled
      ? `Synced · ${appleStatus.itemCount} event${appleStatus.itemCount === 1 ? "" : "s"}`
      : applePermission === "denied"
        ? "Permission denied"
        : "Not connected";

  return (
    <>
      <Stack.Screen
        options={{
          title: "Calendar",
          headerBackButtonDisplayMode: "minimal",
        }}
      />
      <SettingsForm
        footer={
          <SettingsFormText tone="secondary">
            Google Calendar uses Vercel Connect. Apple Calendar syncs privately
            from your iPhone while the app is open.
          </SettingsFormText>
        }
      >
        <SettingsFormText>
          Connect Google Calendar or sync your iPhone’s Apple Calendar so Pearl
          can read upcoming events and add new ones with your approval.
        </SettingsFormText>

        {error ? (
          <SettingsFormText tone="destructive">{error}</SettingsFormText>
        ) : null}

        {loading && googleGrant == null ? <LoadingCenter /> : null}

        {isIos ? (
          <SettingsSection title="Apple Calendar (This iPhone)">
            <SettingsLabeledValue label="Status" value={appleStatusText} />
            {appleStatus?.lastSyncedAt ? (
              <SettingsLabeledValue
                label="Last synced"
                value={formatLastSynced(appleStatus.lastSyncedAt)}
              />
            ) : null}
            {appleStatus?.enabled ? (
              <SettingsLabeledValue
                label="Synced from"
                value={formatSyncDevice(appleStatus)}
              />
            ) : null}
            {applePermission === "denied" ? (
              <SettingsButton
                label="Open iOS Settings"
                onPress={openDeviceSettings}
              />
            ) : appleNativeAvailable ? (
              <SettingsButton
                disabled={busy}
                label={
                  busyId === "apple-sync"
                    ? "Syncing…"
                    : appleStatus?.enabled
                      ? "Sync now"
                      : "Enable Apple Calendar"
                }
                onPress={() => void enableOrSyncAppleCalendar()}
              />
            ) : null}
            {appleStatus?.enabled ? (
              <SettingsButton
                destructive
                disabled={busy}
                label={
                  busyId === "apple-disconnect"
                    ? "Disconnecting…"
                    : "Disconnect"
                }
                onPress={confirmDisconnectApple}
              />
            ) : null}
          </SettingsSection>
        ) : null}

        {isIos &&
        applePermission === "granted" &&
        deviceCalendars.length > 0 ? (
          <SettingsSection title="Apple calendars to sync">
            {deviceCalendars.map((calendar) => {
              const checked = selectedAppleCalendarIds.includes(calendar.id);
              return (
                <Pressable
                  key={calendar.id}
                  onPress={() => toggleAppleCalendar(calendar.id)}
                  className="flex-row items-center justify-between px-4 py-3"
                >
                  <View className="flex-row items-center gap-2.5">
                    {calendar.color ? (
                      <View
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: calendar.color }}
                      />
                    ) : null}
                    <Text variant="body">{calendar.title}</Text>
                  </View>
                  <Text
                    variant="caption"
                    className={
                      checked ? "text-foreground" : "text-muted-foreground"
                    }
                  >
                    {checked ? "Included" : "Off"}
                  </Text>
                </Pressable>
              );
            })}
          </SettingsSection>
        ) : null}

        <SettingsSection title="Google Calendar">
          <SettingsLabeledValue
            label="Status"
            value={
              (googleGrant
                ? STATUS_LABEL[googleGrant.status]
                : loading
                  ? "Loading…"
                  : "Not connected") +
              (googleGrant?.accountLabel?.trim()
                ? ` · ${googleGrant.accountLabel.trim()}`
                : "")
            }
          />
          {userCode ? (
            <SettingsLabeledValue label="Code" value={userCode} />
          ) : null}
          {googleConnected ? (
            <SettingsButton
              disabled={busy}
              label={busyId === "google" ? "Opening…" : "Update"}
              onPress={() => void authorizeGoogle()}
            />
          ) : googleGrant?.status !== "unavailable" ? (
            <SettingsButton
              disabled={busy}
              label={busyId === "google" ? "Connecting…" : "Connect"}
              onPress={() => void authorizeGoogle()}
            />
          ) : null}
          {googleConnected || googleGrant?.status === "unknown" ? (
            <SettingsButton
              destructive
              disabled={busy}
              label={
                busyId === "google-disconnect" ? "Disconnecting…" : "Disconnect"
              }
              onPress={confirmDisconnectGoogle}
            />
          ) : null}
        </SettingsSection>

        {googleCapabilities ? (
          <CapabilitiesSection
            capabilities={googleCapabilities}
            heading={
              googleConnected
                ? "What Pearl can do with Google Calendar"
                : "What Pearl can do after you connect Google Calendar"
            }
          />
        ) : null}
      </SettingsForm>
    </>
  );
}

function CapabilitiesSection({
  capabilities,
  heading,
}: {
  readonly capabilities: PluginCapabilities;
  readonly heading: string;
}) {
  return (
    <SettingsSection title={heading}>
      {capabilities.canDo.map((item) => (
        <SettingsFormText key={item} tone="secondary">
          {`• ${item}`}
        </SettingsFormText>
      ))}
      {capabilities.needsApproval.length > 0 ? (
        <>
          <SettingsFormText>Needs your approval</SettingsFormText>
          {capabilities.needsApproval.map((item) => (
            <SettingsFormText key={item} tone="secondary">
              {`• ${item}`}
            </SettingsFormText>
          ))}
        </>
      ) : null}
    </SettingsSection>
  );
}
