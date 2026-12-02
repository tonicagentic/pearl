import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Platform,
} from "react-native";
import * as Linking from "expo-linking";
import { Stack, useFocusEffect } from "expo-router";

import {
  SettingsButton,
  SettingsForm,
  SettingsFormText,
  SettingsLabeledValue,
  SettingsSection,
} from "@/components/settings/native";
import {
  capabilitiesForConnection,
  type PluginCapabilities,
} from "../../../lib/plugins/capabilities";
import {
  authorizeConnection,
  getConnectionGrants,
  revokeConnection,
  type ConnectionGrantSummary,
} from "@/src/connections-client";

function validatedHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() !== value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      !!url.hostname &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

const GOOGLE_STATUS: Record<ConnectionGrantSummary["status"], string> = {
  available: "Available",
  connected: "Connected",
  "not-connected": "Not connected",
  unavailable: "Unavailable",
  unknown: "Unable to verify",
};

/** Mobile Settings → Calendar: Google OAuth. */
export function CalendarScreen() {
  const [googleGrant, setGoogleGrant] =
    useState<ConnectionGrantSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [userCode, setUserCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const waitingForReturn = useRef(false);
  const busy = loading || busyId !== null;
  const googleCapabilities = capabilitiesForConnection("calendar");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const grants = await getConnectionGrants();
      if (mounted.current) {
        setGoogleGrant(
          grants.find((item) => item.id === "calendar") ?? null,
        );
        if (grants.some((item) => item.id === "calendar" && item.status === "connected")) {
          setUserCode(null);
        }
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
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  useEffect(() => {
    mounted.current = true;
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

  const googleConnected = googleGrant?.status === "connected";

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
            Google Calendar uses Vercel Connect. Pearl never stores Google tokens
            on this device.
          </SettingsFormText>
        }
      >
        <SettingsFormText>
          Connect Google Calendar so Pearl can read upcoming events and help you
          plan around your day.
        </SettingsFormText>

        {error ? (
          <SettingsFormText tone="destructive">{error}</SettingsFormText>
        ) : null}

        {loading && googleGrant == null ? (
          <ActivityIndicator accessibilityLabel="Loading calendars" />
        ) : null}

        <SettingsSection title="Google Calendar">
          <SettingsLabeledValue
            label="Status"
            value={
              (googleGrant
                ? GOOGLE_STATUS[googleGrant.status]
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
