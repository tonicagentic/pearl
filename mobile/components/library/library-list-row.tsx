import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";

/** Flat Space-style library row: icon tile, title, date subtitle. */
export function LibraryListRow({
  title,
  subtitle,
  icon,
  onPress,
  onLongPress,
  trailing,
  busy = false,
  accessibilityLabel,
}: {
  readonly title: string;
  readonly subtitle: string;
  readonly icon: ReactNode;
  readonly onPress: () => void;
  readonly onLongPress?: () => void;
  readonly trailing?: ReactNode;
  readonly busy?: boolean;
  readonly accessibilityLabel?: string;
}) {
  return (
    <View className="flex-row items-center gap-2 border-b border-border/40">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? [title, subtitle].filter(Boolean).join(", ")}
        accessibilityState={{ busy, disabled: busy }}
        className="min-h-14 min-w-0 flex-1 flex-row items-center gap-3 py-3 active:opacity-80"
        onPress={onPress}
        onLongPress={onLongPress}
        disabled={busy}
      >
        <View className="size-10 items-center justify-center overflow-hidden rounded-[10px] bg-muted">
          {icon}
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="label" numberOfLines={2}>
            {title}
          </Text>
          {subtitle ? (
            <Text variant="caption" tone="muted" numberOfLines={1} className="tabular-nums">
              {subtitle}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {busy ? (
        <ActivityIndicator />
      ) : trailing ? (
        <View className="min-h-11 min-w-11 flex-row items-center justify-center gap-1">{trailing}</View>
      ) : null}
    </View>
  );
}
