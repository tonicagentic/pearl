import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/ui/text";

/** Row inside a SettingsCard (icon + label + optional detail/trailing). */
export function SettingsRow({
  icon,
  label,
  detail,
  detailAccent,
  labelDestructive,
  trailing,
  onPress,
  showSeparator,
  testID,
  accessibilityLabel,
  iconClassName,
}: {
  readonly icon?: ReactNode;
  readonly label: string;
  readonly detail?: string;
  readonly detailAccent?: boolean;
  readonly labelDestructive?: boolean;
  readonly trailing?: ReactNode;
  readonly onPress?: () => void;
  readonly showSeparator?: boolean;
  readonly testID?: string;
  readonly accessibilityLabel?: string;
  readonly iconClassName?: string;
}) {
  const rowContent = (
    <>
      {icon ? (
        <View
          className={
            iconClassName ?? "size-6 items-center justify-center"
          }
        >
          {icon}
        </View>
      ) : null}
      <Text
        variant="label"
        tone={labelDestructive ? "destructive" : "default"}
        className="min-w-0 flex-1"
        numberOfLines={1}
      >
        {label}
      </Text>
      {detail ? (
        <Text
          variant="body"
          tone={detailAccent ? "primary" : "muted"}
          className="max-w-[42%] text-right"
          numberOfLines={1}
        >
          {detail}
        </Text>
      ) : null}
      {trailing}
      {onPress ? (
        <Text variant="title" tone="muted" weight="light" className="opacity-40">
          ›
        </Text>
      ) : null}
    </>
  );
  return (
    <View>
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? label}
          className="active:bg-muted/80"
          onPress={onPress}
          style={styles.row}
          testID={testID}
        >
          {rowContent}
        </Pressable>
      ) : (
        <View style={styles.row}>{rowContent}</View>
      )}
      {showSeparator ? (
        <View
          className={
            icon ? "ml-[50px] h-px bg-border" : "ml-3.5 h-px bg-border"
          }
          style={styles.separatorHairline}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  separatorHairline: {
    height: StyleSheet.hairlineWidth,
  },
});
