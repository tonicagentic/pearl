import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, Platform, View } from "react-native";
import * as Crypto from "expo-crypto";
import { currentStore, lockStore, openStore } from "./store";
import { AGENT_URL, isCustomAgentUrl } from "../eve-transport";

/** Mounted with a key so the previous account is never visible while unlocking. */
export function OfflineBoundary({
  userId,
  email,
  children,
}: {
  userId: string | null;
  email: string | null;
  children: ReactNode;
}) {
  const [ready, setReady] = useState(!userId || Platform.OS === "web");
  const [legacyEmail] = useState(isCustomAgentUrl() ? null : email);
  useEffect(() => {
    if (!userId || Platform.OS === "web") return;
    let cancelled = false;
    let opened: ReturnType<typeof currentStore>;
    void (async () => {
      try {
        const scope = await Crypto.digestStringAsync(
          Crypto.CryptoDigestAlgorithm.SHA256,
          JSON.stringify([AGENT_URL, userId]),
        );
        if (cancelled) return;
        await openStore(scope, legacyEmail, () => cancelled);
        opened = currentStore();
      } catch {
        if (!cancelled)
          Alert.alert(
            "Offline storage unavailable",
            "Pearl couldn’t open encrypted storage. Online data is available. Reopen Pearl to retry before making offline changes.",
          );
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
      if (opened && opened === currentStore()) lockStore();
    };
  }, [userId, legacyEmail]);
  return ready ? (
    children
  ) : (
    <View style={{ flex: 1, justifyContent: "center" }}>
      <ActivityIndicator accessibilityLabel="Opening saved data" />
    </View>
  );
}
