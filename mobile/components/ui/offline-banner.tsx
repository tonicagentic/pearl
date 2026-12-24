import { useState } from "react";
import { Alert, Modal, Pressable, ScrollView, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { RefreshIcon } from "@/components/ui/icons";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { useNetworkStatus } from "@/src/network-status";
import { useOfflineSyncStatus } from "@/src/offline-mutation-queue";

function describeChange(value: unknown): string {
  if (value == null) return "Cleared";
  if (typeof value !== "object") return String(value);
  if (Array.isArray(value)) return value.map(describeChange).join("\n");
  return Object.entries(value)
    .filter(([key]) => !["version", "expectedVersion", "mutationId", "original"].includes(key))
    .map(([key, field]) => {
      const label = key.replace(/([A-Z])/g, " $1").replace(/^./, letter => letter.toUpperCase());
      if (key === "markdown") return describeChange(field);
      return `${label}: ${describeChange(field)}`;
    }).join("\n");
}

function useOfflineBannerState() {
  const { offline } = useNetworkStatus();
  const sync = useOfflineSyncStatus();
  const visible = Boolean(
    sync.failures?.length || offline || sync.syncing || sync.pendingCount ||
      sync.lastSyncError || sync.progress,
  );
  return { offline, sync, visible };
}

export function useHasOfflineBanner() {
  return useOfflineBannerState().visible;
}

/** Neutral offline + queued-sync status banner — one per surface, never noisy. */
export function OfflineBanner({
  compact = false,
  className,
}: {
  readonly compact?: boolean;
  readonly className?: string;
}) {
  const { offline, sync, visible } = useOfflineBannerState();
  const { pendingCount, syncing, lastSyncError, flushNow, progress, failures, resolve } = sync;
  const [review, setReview] = useState(false);
  const failed = failures?.[0];
  if (failed) {
    const close = () => setReview(false);
    const choose = (choice: "retry" | "discard" | "overwrite") => {
      close();
      resolve(failed.queueId, choice);
    };
    const op = failed.op;
    const remote = failed.failure?.remote;
    return (
      <Pressable accessibilityRole="button" onPress={() => setReview(true)} className="px-5 py-2">
        <Text variant="caption" tone="destructive">
          {failures.length} {failures.length === 1 ? "change needs" : "changes need"} review. Tap to resolve.
        </Text>
        <Modal visible={review} presentationStyle="pageSheet" onRequestClose={close}>
          <View className="flex-1 gap-4 bg-background px-6 pb-10 pt-6">
            <Pressable onPress={close} accessibilityRole="button"><Text>Close</Text></Pressable>
            <Text>{failed.failure?.message}</Text>
            <ScrollView className="flex-1">
              <Text variant="secondary">Your saved change</Text>
              <Text selectable>{describeChange("payload" in op ? op.payload : op)}</Text>
              {remote != null && <>
                <Text variant="secondary">Server version</Text>
                <Text selectable>{describeChange(remote)}</Text>
              </>}
            </ScrollView>
            <Pressable accessibilityRole="button" onPress={() => choose("retry")}><Text>Retry sync</Text></Pressable>
            {op.kind.endsWith(":update") && remote != null && (
              <Pressable accessibilityRole="button" onPress={() => Alert.alert("Replace the server version?", "This will apply your changes to the version shown above.", [
                {text:"Cancel",style:"cancel"}, {text:"Replace",style:"destructive",onPress:()=>choose("overwrite")},
              ])}><Text>Use my version</Text></Pressable>
            )}
            <Pressable accessibilityRole="button" onPress={() => Alert.alert("Discard this change?", "Your local edit will no longer sync. This cannot be undone.", [
              {text:"Cancel",style:"cancel"}, {text:"Discard",style:"destructive",onPress:()=>choose("discard")},
            ])}><Text tone="destructive">Discard local change</Text></Pressable>
          </View>
        </Modal>
      </Pressable>
    );
  }

  if (!visible) return null;

  let message: string;
  let tone: "muted" | "destructive" = "muted";
  let tappable = false;

  if (offline) {
    message =
      pendingCount > 0
        ? `You're offline · ${pendingCount} change${pendingCount === 1 ? "" : "s"} waiting to sync.`
        : "You’re offline. Changes will sync when you reconnect.";
  } else if (syncing || (pendingCount > 0 && !lastSyncError)) {
    message = `Syncing ${pendingCount} change${pendingCount === 1 ? "" : "s"}…`;
  } else if (!lastSyncError && progress) {
    const delayed = progress.kind === "delayed";
    const title = delayed ? "Sync delayed" : "Saving for offline use";
    const detail = delayed
      ? "Pearl will retry automatically."
      : `${progress.done} of ${progress.total}`;
    return (
      <View className={cn(compact ? "px-5 py-2" : "mx-5 mb-2", className)}>
        <View
          accessible
          accessibilityRole="text"
          accessibilityLabel={`${title}. ${detail}`}
          accessibilityLiveRegion="polite"
          className="max-w-full flex-row items-center gap-2.5 self-start rounded-2xl border border-border/60 bg-muted/60 px-3 py-2"
        >
          <Icon as={RefreshIcon} size={16} className="text-muted-foreground" />
          <View className="shrink">
            <Text variant="secondary" weight="semibold">{title}</Text>
            <Text variant="caption">{detail}</Text>
          </View>
        </View>
      </View>
    );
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
