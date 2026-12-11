import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { useNetworkStatus } from "@/src/network-status";
import { useOfflineSyncStatus } from "@/src/offline-mutation-queue";

/** Neutral offline + queued-sync status banner — one per surface, never noisy. */
export function OfflineBanner({
  compact = false,
  className,
}: {
  readonly compact?: boolean;
  readonly className?: string;
}) {
  const { offline } = useNetworkStatus();
  const { pendingCount, syncing, lastSyncError, flushNow } =
    useOfflineSyncStatus();

  if (!offline && !syncing && pendingCount === 0 && !lastSyncError) {
    return null;
  }

  let message: string;
  let tone: "muted" | "destructive" = "muted";
  let tappable = false;

  if (offline) {
    message =
      pendingCount > 0
        ? `You're offline · ${pendingCount} change${pendingCount === 1 ? "" : "s"} waiting to sync.`
        : "You're offline. Showing what was last saved.";
  } else if (syncing || pendingCount > 0) {
    message = `Syncing ${pendingCount} change${pendingCount === 1 ? "" : "s"}…`;
  } else {
    message = `${lastSyncError} Tap to retry.`;
    tone = "destructive";
    tappable = true;
  }

  const containerClassName = cn(
    compact
      ? "px-5 py-2"
      : "mx-4 mb-2 rounded-xl bg-muted/60 px-3 py-2",
    tone === "destructive" && !compact ? "bg-destructive/10" : null,
    className,
  );

  if (tappable) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLiveRegion="polite"
        className={containerClassName}
        onPress={() => void flushNow()}
      >
        <Text variant="caption" tone="destructive">
          {message}
        </Text>
      </Pressable>
    );
  }

  return (
    <View
      className={containerClassName}
      accessibilityRole="text"
      accessibilityLiveRegion="polite"
    >
      <Text variant="caption" tone={tone}>
        {message}
      </Text>
    </View>
  );
}
