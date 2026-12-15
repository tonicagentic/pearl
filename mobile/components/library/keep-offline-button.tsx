import { useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Alert, Pressable } from "react-native";
import { Text } from "@/components/ui/text";
import { artifactOfflineState, keepArtifactOffline } from "@/src/artifacts-client";
import { hasStore, subscribeLocal } from "@/src/offline/store";

export function KeepOfflineButton({ pathname }: { readonly pathname: string }) {
  const [working, setWorking] = useState(false);
  const pinned = useSyncExternalStore(subscribeLocal, () => artifactOfflineState(pathname).pinned, () => false);
  if (!hasStore()) return null;
  if (working) return <ActivityIndicator />;
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel="Keep offline"
      accessibilityState={{ checked: pinned }}
      className="min-h-11 justify-center px-1"
      onPress={() => {
        setWorking(true);
        void keepArtifactOffline(pathname, !pinned)
          .catch((error) => Alert.alert("Could not update offline copy", error.message))
          .finally(() => setWorking(false));
      }}
    >
      <Text variant="caption" tone={pinned ? "default" : "muted"}>
        {pinned ? "Kept offline" : "Keep offline"}
      </Text>
    </Pressable>
  );
}
